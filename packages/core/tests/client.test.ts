import { describe, expect, expectTypeOf, it } from 'vitest'

import {
  MemoryChangeFeed,
  MemoryStore,
  clientPayload,
  createBenchdog,
  defineFlags,
  verifyAuditChain,
} from '../src/index.js'
import type { AuditInput, Flag } from '../src/index.js'

const who: AuditInput = { actor: { id: 'user:42', name: 'Joe' }, source: 'api', reason: 'test' }
const at = (iso: string) => () => Date.parse(iso)

describe('MemoryStore', () => {
  it('writes a change and an audit entry in one step', async () => {
    const store = new MemoryStore({ clock: at('2026-12-01T12:00:00Z') })
    await store.write('production', { kind: 'putFlag', flag: { key: 'a' } }, who)
    await store.write(
      'production',
      { kind: 'putFlag', flag: { key: 'a', gates: { boolean: true } } },
      who,
    )

    expect((await store.load('production')).flags.a).toEqual({ key: 'a', gates: { boolean: true } })
    const log = await store.auditLog('production')
    expect(log.map(e => [e.seq, e.action])).toEqual([
      [1, 'flag.create'],
      [2, 'flag.update'],
    ])
    expect(log[1]!.before).toEqual({ key: 'a' })
    expect(log[0]!.at).toBe('2026-12-01T12:00:00Z')
    expect(await verifyAuditChain(log)).toEqual({ valid: true })
  })

  it('keeps each environment apart', async () => {
    const store = new MemoryStore()
    await store.write('staging', { kind: 'putFlag', flag: { key: 'a' } }, who)
    expect((await store.load('production')).flags).toEqual({})
    expect(await store.auditLog('production')).toEqual([])
  })

  it('changes the version on each write', async () => {
    const store = new MemoryStore()
    const v0 = await store.version('production')
    await store.write('production', { kind: 'putFlag', flag: { key: 'a' } }, who)
    expect(await store.version('production')).not.toBe(v0)
  })

  it('refuses to delete a flag that does not exist', async () => {
    const store = new MemoryStore()
    await expect(
      store.write('production', { kind: 'deleteFlag', key: 'nope' }, who),
    ).rejects.toThrow(/nope/)
    expect(await store.auditLog('production')).toEqual([])
  })

  it('gives copies, so a caller cannot change the stored data', async () => {
    const store = new MemoryStore()
    await store.write('production', { kind: 'putFlag', flag: { key: 'a' } }, who)
    const set = await store.load('production')
    set.flags.a!.enabled = false
    expect((await store.load('production')).flags.a!.enabled).toBeUndefined()
  })

  it('stores segments', async () => {
    const store = new MemoryStore()
    await store.write('production', { kind: 'putSegment', name: 'pro', expression: true }, who)
    expect((await store.load('production')).segments).toEqual({ pro: true })
    await store.write('production', { kind: 'deleteSegment', name: 'pro' }, who)
    expect((await store.load('production')).segments).toEqual({})
    expect((await store.auditLog('production')).map(e => e.action)).toEqual([
      'segment.create',
      'segment.delete',
    ])
  })
})

const flags = defineFlags({
  'new-checkout': { type: 'boolean' },
  theme: { type: 'string', variations: ['classic', 'ocean'] },
  price: { type: 'number' },
})

const seed = async (...list: Flag[]) => {
  const store = new MemoryStore()
  for (const flag of list) await store.write('production', { kind: 'putFlag', flag }, who)
  return store
}

describe('createBenchdog', () => {
  it('evaluates from a loaded snapshot', async () => {
    const store = await seed({ key: 'new-checkout', gates: { actors: ['user:1'] } })
    const benchdog = createBenchdog({ store, environment: 'production', flags })
    await benchdog.ready()
    expect(benchdog.enabled('new-checkout', { id: 'user:1' })).toBe(true)
    expect(benchdog.enabled('new-checkout', { id: 'user:2' })).toBe(false)
  })

  it('gives the default before it is ready', () => {
    const benchdog = createBenchdog({ store: new MemoryStore(), environment: 'production', flags })
    expect(benchdog.enabled('new-checkout')).toBe(false)
    expect(benchdog.details('new-checkout').errorCode).toBe('FLAG_NOT_FOUND')
  })

  it('reads typed values', async () => {
    const store = await seed({
      key: 'theme',
      type: 'string',
      variations: [
        { key: 'classic', value: 'classic' },
        { key: 'ocean', value: 'ocean' },
      ],
      offVariation: 'classic',
      onVariation: 'ocean',
      gates: { boolean: true },
    })
    const benchdog = createBenchdog({ store, environment: 'production', flags })
    await benchdog.ready()
    const theme = benchdog.value('theme', undefined, 'classic')
    expect(theme).toBe('ocean')
    expectTypeOf(theme).toEqualTypeOf<'classic' | 'ocean'>()
    expectTypeOf(benchdog.value('price', undefined, 0)).toEqualTypeOf<number>()
  })

  it('refuses unknown keys and wrong value types at compile time', () => {
    const benchdog = createBenchdog({ store: new MemoryStore(), environment: 'production', flags })
    // @ts-expect-error: not a declared flag
    benchdog.enabled('new-chekout')
    // @ts-expect-error: theme is not a boolean flag
    benchdog.enabled('theme')
    // @ts-expect-error: the default must be a theme variation
    benchdog.value('theme', undefined, 'neon')
  })

  it('uses registered groups', async () => {
    const store = await seed({ key: 'new-checkout', gates: { groups: ['admins'] } })
    const benchdog = createBenchdog({
      store,
      environment: 'production',
      flags,
      groups: { admins: actor => actor.attributes?.admin === true },
    })
    await benchdog.ready()
    expect(benchdog.enabled('new-checkout', { id: 'u', attributes: { admin: true } })).toBe(true)
  })

  it('loads again when the change feed reports a change', async () => {
    const store = await seed({ key: 'new-checkout' })
    const feed = new MemoryChangeFeed()
    const benchdog = createBenchdog({ store, environment: 'production', flags, feed })
    await benchdog.ready()
    expect(benchdog.enabled('new-checkout')).toBe(false)

    await store.write(
      'production',
      { kind: 'putFlag', flag: { key: 'new-checkout', gates: { boolean: true } } },
      who,
    )
    await feed.publish('production')
    await benchdog.settled()
    expect(benchdog.enabled('new-checkout')).toBe(true)
    benchdog.close()
  })

  it('ignores changes to other environments', async () => {
    const store = await seed({ key: 'new-checkout' })
    let loads = 0
    const counting = {
      ...store,
      load: (env: string) => (loads++, store.load(env)),
      version: store.version.bind(store),
      write: store.write.bind(store),
      auditLog: store.auditLog.bind(store),
      capabilities: store.capabilities,
    }
    const feed = new MemoryChangeFeed()
    const benchdog = createBenchdog({ store: counting, environment: 'production', flags, feed })
    await benchdog.ready()
    await feed.publish('staging')
    await benchdog.settled()
    expect(loads).toBe(1)
    benchdog.close()
  })

  it('tells listeners after a reload', async () => {
    const store = await seed({ key: 'new-checkout' })
    const benchdog = createBenchdog({ store, environment: 'production', flags })
    const seen: string[] = []
    benchdog.onChange(() => seen.push('change'))
    await benchdog.ready()
    await benchdog.refresh()
    expect(seen).toEqual(['change', 'change'])
  })
})

describe('clientPayload', () => {
  it('has only the flags with the client tag', async () => {
    const store = await seed(
      { key: 'new-checkout', gates: { boolean: true }, tags: ['client'] },
      { key: 'secret', gates: { boolean: true } },
    )
    const payload = clientPayload(
      await store.load('production'),
      { actor: { id: 'u' } },
      {
        clock: at('2026-12-01T12:00:00Z'),
      },
    )
    expect(payload).toEqual({
      environment: 'production',
      generatedAt: '2026-12-01T12:00:00Z',
      flags: { 'new-checkout': { value: true, variation: 'on' } },
    })
  })
})
