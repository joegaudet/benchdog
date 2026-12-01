import { verifyAuditChain } from '@benchdog-ts/core'
import type { AuditInput, Flag, FlagStore } from '@benchdog-ts/core'
import { describe, expect, it } from 'vitest'

const who: AuditInput = { actor: { id: 'user:42', name: 'Zoë' }, source: 'api', reason: 'test' }

/**
 * Runs the store contract. `makeStore` MUST give a store with no data. A store that keeps data
 * between tests can use a new environment name for each call of `env()`.
 */
export function storeContract(name: string, makeStore: () => Promise<FlagStore> | FlagStore): void {
  let counter = 0
  const env = () => `env-${Date.now().toString(36)}-${counter++}`

  describe(`${name}: FlagStore contract`, () => {
    it('writes a change and an audit entry in one step', async () => {
      const store = await makeStore()
      const e = env()
      await store.write(e, { kind: 'putFlag', flag: { key: 'a' } }, who)
      await store.write(e, { kind: 'putFlag', flag: { key: 'a', gates: { boolean: true } } }, who)

      expect((await store.load(e)).flags).toEqual({ a: { key: 'a', gates: { boolean: true } } })
      const log = await store.auditLog(e)
      expect(log.map(x => [x.seq, x.action, x.flag])).toEqual([
        [1, 'flag.create', 'a'],
        [2, 'flag.update', 'a'],
      ])
      expect(log[0]!.actor).toEqual(who.actor)
      expect(log[1]!.before).toEqual({ key: 'a' })
      expect(await verifyAuditChain(log)).toEqual({ valid: true })
    })

    it('gives an empty flag set for an unknown environment', async () => {
      const store = await makeStore()
      const set = await store.load(env())
      expect(set.flags).toEqual({})
      expect(set.segments ?? {}).toEqual({})
    })

    it('keeps each environment apart', async () => {
      const store = await makeStore()
      const [a, b] = [env(), env()]
      await store.write(a, { kind: 'putFlag', flag: { key: 'x' } }, who)
      expect((await store.load(b)).flags).toEqual({})
      expect(await store.auditLog(b)).toEqual([])
    })

    it('changes the version on each write', async () => {
      const store = await makeStore()
      const e = env()
      const v0 = await store.version(e)
      await store.write(e, { kind: 'putFlag', flag: { key: 'a' } }, who)
      const v1 = await store.version(e)
      await store.write(e, { kind: 'deleteFlag', key: 'a' }, who)
      expect(new Set([v0, v1, await store.version(e)]).size).toBe(3)
    })

    it('refuses to delete a flag that does not exist, and writes no entry', async () => {
      const store = await makeStore()
      const e = env()
      // By name: the store and this suite can load two copies of the core package.
      await expect(store.write(e, { kind: 'deleteFlag', key: 'nope' }, who)).rejects.toMatchObject({
        name: 'NotFoundError',
      })
      expect(await store.auditLog(e)).toEqual([])
    })

    it('gives copies, so a caller cannot change the stored data', async () => {
      const store = await makeStore()
      const e = env()
      await store.write(e, { kind: 'putFlag', flag: { key: 'a' } }, who)
      const set = await store.load(e)
      set.flags.a!.enabled = false
      expect((await store.load(e)).flags.a!.enabled).toBeUndefined()
    })

    it('stores segments', async () => {
      const store = await makeStore()
      const e = env()
      const expression = { Equal: [{ Property: 'plan' }, 'pro'] }
      await store.write(e, { kind: 'putSegment', name: 'pro', expression }, who)
      expect((await store.load(e)).segments).toEqual({ pro: expression })
      await store.write(e, { kind: 'deleteSegment', name: 'pro' }, who)
      expect((await store.load(e)).segments ?? {}).toEqual({})
      expect((await store.auditLog(e)).map(x => [x.action, x.segment])).toEqual([
        ['segment.create', 'pro'],
        ['segment.delete', 'pro'],
      ])
    })

    it('keeps every field of a large flag, with Unicode', async () => {
      const store = await makeStore()
      const e = env()
      const flag: Flag = {
        key: 'theme',
        type: 'object',
        variations: [
          {
            key: 'a',
            value: { label: 'Zoë 🚩', columns: 2, ratio: 0.333, list: [1, 'two', null] },
          },
          { key: 'b', value: { long: 'x'.repeat(20_000) } },
        ],
        offVariation: 'a',
        onVariation: 'b',
        gates: {
          actors: Array.from({ length: 500 }, (_, i) => `user:${i}`),
          percentageOfActors: 33.333,
        },
        rules: [
          {
            id: 'r',
            expression: { Segment: 'pro' },
            serve: { rollout: [{ variation: 'a', weight: 100 }] },
          },
        ],
        schedule: [{ at: '2026-01-01T00:00:00Z', set: { enabled: false } }],
        tags: ['client'],
      }
      await store.write(e, { kind: 'putFlag', flag }, who)
      expect((await store.load(e)).flags.theme).toEqual(flag)
      expect((await store.auditLog(e))[0]!.after).toEqual(flag)
    })

    it('gives a gapless, valid chain under concurrent writes', async () => {
      const store = await makeStore()
      const e = env()
      await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          store.write(e, { kind: 'putFlag', flag: { key: `f${i}` } }, who),
        ),
      )
      const log = await store.auditLog(e)
      expect(log.map(x => x.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
      expect(await verifyAuditChain(log)).toEqual({ valid: true })
      expect(Object.keys((await store.load(e)).flags).sort()).toEqual([
        'f0',
        'f1',
        'f2',
        'f3',
        'f4',
        'f5',
        'f6',
        'f7',
      ])
    })
  })
}
