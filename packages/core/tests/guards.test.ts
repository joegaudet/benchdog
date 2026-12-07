import { metricStoreContract } from '@benchdog-ts/store-tests'
import { describe, expect, it } from 'vitest'

import {
  MemoryMetricStore,
  MemoryStore,
  checkGuard,
  exposure,
  haltedFlag,
  lastExposureChange,
  rollbackFlag,
  rolloutComplete,
  withAuditSinks,
} from '../src/index.js'
import type { AuditEntry, AuditInput, Flag, Guard } from '../src/index.js'

metricStoreContract('MemoryMetricStore', () => new MemoryMetricStore())

const who: AuditInput = { actor: { id: 'joe' }, source: 'dashboard' }
const HOUR = 3_600_000

const guard: Guard = {
  id: 'errors',
  flag: 'tracker.story-stick',
  metric: 'client.errors',
  control: 'off',
  maxIncrease: 0.2,
  minCount: 100,
  windowMinutes: 60,
  action: 'halt',
}

describe('checkGuard', () => {
  it('breaches when the mean of a variation is over the control by more than the limit', () => {
    const health = checkGuard(guard, {
      off: { count: 200, sum: 10 },
      on: { count: 200, sum: 30 },
    })
    expect(health.state).toBe('breach')
    expect(health.control).toEqual({ variation: 'off', count: 200, mean: 0.05 })
    expect(health.variations).toEqual([{ variation: 'on', count: 200, mean: 0.15, breach: true }])
  })

  it('is ok when the variation is inside the limit', () => {
    const health = checkGuard(guard, { off: { count: 200, sum: 10 }, on: { count: 200, sum: 11 } })
    expect(health.state).toBe('ok')
    expect(health.variations[0]!.breach).toBe(false)
  })

  it('waits for the minimum count on each side, so one error does not halt a rollout', () => {
    expect(checkGuard(guard, { off: { count: 200, sum: 0 }, on: { count: 3, sum: 3 } }).state).toBe(
      'waiting',
    )
    expect(
      checkGuard(guard, { off: { count: 2, sum: 0 }, on: { count: 300, sum: 90 } }).state,
    ).toBe('waiting')
    expect(checkGuard(guard, {}).state).toBe('waiting')
  })
})

describe('halt and roll back', () => {
  it('halts to an exposure of 0 and keeps the flag on for named actors', () => {
    const flag: Flag = {
      key: 'f',
      gates: { boolean: true, percentageOfActors: 25, actors: ['user:1'] },
      fallthrough: { variation: 'on' },
    }
    const halted = haltedFlag(flag, 'off')
    expect(exposure(halted)).toBe(0)
    expect(halted.enabled).toBeUndefined()
    expect(halted.gates).toEqual({ actors: ['user:1'] })
    expect(halted.fallthrough).toEqual({ variation: 'off' })
  })

  it('halts to 0 when the off variation of the flag is not "off"', () => {
    const flag: Flag = {
      key: 'f',
      variations: [
        { key: 'control', value: false },
        { key: 'new', value: true },
      ],
      offVariation: 'control',
      fallthrough: { variation: 'new' },
    }
    expect(exposure(haltedFlag(flag, 'control'))).toBe(0)
  })

  it('rolls back to the flag before the last rise of the exposure', async () => {
    const store = new MemoryStore()
    await store.write('p', { kind: 'putFlag', flag: { key: 'f' } }, who)
    const at10: Flag = { key: 'f', gates: { percentageOfActors: 10 } }
    await store.write('p', { kind: 'putFlag', flag: at10 }, who)
    await store.write(
      'p',
      { kind: 'putFlag', flag: { key: 'f', gates: { percentageOfActors: 50 } } },
      who,
    )
    expect(rollbackFlag(await store.auditLog('p'), 'f')).toEqual(at10)
  })

  it('gives no roll back when the last rise made the flag', async () => {
    const store = new MemoryStore()
    await store.write('p', { kind: 'putFlag', flag: { key: 'f', gates: { boolean: true } } }, who)
    expect(rollbackFlag(await store.auditLog('p'), 'f')).toBeNull()
  })
})

/** An audit log of one flag, with an entry at each hour of `steps` and the exposure after it. */
async function logOf(steps: [hour: number, percent: number, action?: string][]) {
  let now = 0
  const store = new MemoryStore({ clock: () => now })
  for (const [hour, percent, action] of steps) {
    now = hour * HOUR
    await store.write(
      'production',
      { kind: 'putFlag', flag: { key: 'f', gates: { percentageOfActors: percent } } },
      { ...who, ...(action ? { action: action as AuditEntry['action'] } : {}) },
    )
  }
  return store.auditLog('production')
}

describe('rolloutComplete', () => {
  it('is true after 24 hours at 100% with no halt', async () => {
    const log = await logOf([
      [0, 25],
      [48, 100],
    ])
    expect(rolloutComplete(log, 'f', 71 * HOUR)).toBe(false)
    expect(rolloutComplete(log, 'f', 72 * HOUR)).toBe(true)
  })

  it('counts the hold from the second time at 100% after a halt', async () => {
    const log = await logOf([
      [0, 100],
      [10, 0, 'rollout.halted'],
      [58, 100],
    ])
    expect(rolloutComplete(log, 'f', 40 * HOUR)).toBe(false)
    expect(rolloutComplete(log, 'f', 81 * HOUR)).toBe(false)
    expect(rolloutComplete(log, 'f', 82 * HOUR)).toBe(true)
  })

  it('is false once rollout.completed is in the log for this time at 100%', async () => {
    const log = await logOf([
      [0, 100],
      [24, 100, 'rollout.completed'],
    ])
    expect(rolloutComplete(log, 'f', 100 * HOUR)).toBe(false)
  })

  it('is false for a flag below 100% and for another flag', async () => {
    const log = await logOf([[0, 50]])
    expect(rolloutComplete(log, 'f', 100 * HOUR)).toBe(false)
    expect(rolloutComplete(log, 'g', 100 * HOUR)).toBe(false)
  })

  it('gives the time of the last change of the exposure', async () => {
    const log = await logOf([
      [0, 25],
      [5, 25],
      [9, 50],
    ])
    expect(lastExposureChange(log, 'f')).toBe(9 * HOUR)
    expect(lastExposureChange(log, 'g')).toBeUndefined()
  })
})

describe('the audit sinks', () => {
  it('get rollout.halted and rollout.completed as each other entry', async () => {
    const seen: string[] = []
    const store = withAuditSinks(new MemoryStore(), [{ send: async e => void seen.push(e.action) }])
    await store.write('p', { kind: 'putFlag', flag: { key: 'f' } }, who)
    await store.write(
      'p',
      { kind: 'putFlag', flag: { key: 'f' } },
      {
        ...who,
        action: 'rollout.halted',
      },
    )
    await store.write(
      'p',
      { kind: 'putFlag', flag: { key: 'f' } },
      {
        ...who,
        action: 'rollout.completed',
      },
    )
    await store.flushSinks()
    expect(seen).toEqual(['flag.create', 'rollout.halted', 'rollout.completed'])
  })
})
