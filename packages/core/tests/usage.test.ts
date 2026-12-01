import { describe, expect, it } from 'vitest'

import { MemoryStore, MemoryUsageStore, createBenchdog, staleFlags } from '../src/index.js'
import type { AuditInput } from '../src/index.js'

const who: AuditInput = { actor: { id: 'joe' }, source: 'api' }
const DAY = 86_400_000

describe('usage recording', () => {
  it('records the last evaluation of each flag, and writes it on flush', async () => {
    const store = new MemoryStore()
    await store.write(
      'production',
      { kind: 'putFlag', flag: { key: 'a', gates: { boolean: true } } },
      who,
    )
    const usage = new MemoryUsageStore()
    let now = Date.parse('2026-12-01T00:00:00Z')
    const benchdog = createBenchdog({
      store,
      environment: 'production',
      usage: { store: usage },
      clock: () => now,
    })
    await benchdog.ready()

    benchdog.details('a')
    now += 1000
    benchdog.details('a')
    expect(await usage.list('production')).toEqual([])

    await benchdog.flushUsage()
    expect(await usage.list('production')).toEqual([
      { flag: 'a', lastEvaluatedAt: '2026-12-01T00:00:01.000Z', lastVariation: 'on', count: 2 },
    ])

    benchdog.details('a')
    await benchdog.flushUsage()
    expect((await usage.list('production'))[0]!.count).toBe(3)
    benchdog.close()
  })

  it('does not record a flag that does not exist', async () => {
    const usage = new MemoryUsageStore()
    const benchdog = createBenchdog({
      store: new MemoryStore(),
      environment: 'production',
      usage: { store: usage },
    })
    await benchdog.ready()
    benchdog.details('nope')
    await benchdog.flushUsage()
    expect(await usage.list('production')).toEqual([])
  })
})

describe('staleFlags', () => {
  const now = Date.parse('2026-12-31T00:00:00Z')

  it('reports a flag that no one evaluated for N days', () => {
    const result = staleFlags(
      { flags: { a: { key: 'a', gates: { percentageOfActors: 50 } } } },
      [
        {
          flag: 'a',
          lastEvaluatedAt: new Date(now - 40 * DAY).toISOString(),
          lastVariation: 'on',
          count: 9,
        },
      ],
      { a: new Date(now - 60 * DAY).toISOString() },
      { now, days: 30 },
    )
    expect(result.a).toMatchObject({ stale: true, staleReason: 'Not evaluated for 30 days' })
  })

  it('reports a flag that is on for everyone with no change for N days', () => {
    const result = staleFlags(
      {
        flags: {
          a: { key: 'a', gates: { boolean: true } },
          b: { key: 'b', gates: { percentageOfActors: 100 } },
        },
      },
      [
        {
          flag: 'a',
          lastEvaluatedAt: new Date(now - DAY).toISOString(),
          lastVariation: 'on',
          count: 1,
        },
        {
          flag: 'b',
          lastEvaluatedAt: new Date(now - DAY).toISOString(),
          lastVariation: 'on',
          count: 1,
        },
      ],
      { a: new Date(now - 45 * DAY).toISOString(), b: new Date(now - 45 * DAY).toISOString() },
      { now, days: 30 },
    )
    expect(result.a).toMatchObject({
      stale: true,
      staleReason: 'The same for everyone for 30 days',
    })
    expect(result.b!.stale).toBe(true)
  })

  it('does not report a flag in a rollout that people use', () => {
    const result = staleFlags(
      { flags: { a: { key: 'a', gates: { percentageOfActors: 50 } } } },
      [
        {
          flag: 'a',
          lastEvaluatedAt: new Date(now - DAY).toISOString(),
          lastVariation: 'on',
          count: 1,
        },
      ],
      { a: new Date(now - 90 * DAY).toISOString() },
      { now, days: 30 },
    )
    expect(result.a).toEqual({
      lastEvaluatedAt: new Date(now - DAY).toISOString(),
      lastVariation: 'on',
      count: 1,
      stale: false,
    })
  })

  it('gives a new flag time before it reports it', () => {
    const result = staleFlags(
      { flags: { a: { key: 'a' } } },
      [],
      { a: new Date(now - DAY).toISOString() },
      { now, days: 30 },
    )
    expect(result.a).toEqual({ lastEvaluatedAt: null, lastVariation: null, count: 0, stale: false })
  })
})
