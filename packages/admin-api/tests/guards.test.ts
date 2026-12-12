import { MemoryMetricStore, MemoryStore, exposure } from '@benchdog-ts/core'
import type { Flag, Guard } from '@benchdog-ts/core'
import { describe, expect, it } from 'vitest'

import { GUARDS_ACTOR, createAdminApi } from '../src/index.js'
import type { Role } from '../src/index.js'

const HOUR = 3_600_000
const SECRET = 'cron-secret'
const FLAG = 'tracker.story-stick'

const guard: Guard = {
  id: 'errors',
  flag: FLAG,
  metric: 'client.errors',
  control: 'off',
  maxIncrease: 0.2,
  minCount: 100,
  windowMinutes: 60,
  action: 'halt',
}

/** A backend with a flag at `percent`, set `hoursAgo` hours ago in production. */
async function setup(
  options: { percent?: number; hoursAgo?: number; role?: Role; protect?: boolean } = {},
) {
  let now = Date.now() - (options.hoursAgo ?? 1) * HOUR
  const store = new MemoryStore({ clock: () => now })
  const metrics = new MemoryMetricStore()
  const who = { actor: { id: 'joe' }, source: 'dashboard' as const }
  await store.write('production', { kind: 'putFlag', flag: { key: FLAG } }, who)
  const flag: Flag = {
    key: FLAG,
    gates: { percentageOfActors: options.percent ?? 25, actors: ['user:joe'] },
  }
  await store.write('production', { kind: 'putFlag', flag }, { ...who, action: 'rollout.step' })
  now = Date.now()
  const handle = createAdminApi({
    store,
    metrics,
    environments: [{ name: 'production', ...(options.protect ? { protected: true } : {}) }],
    authenticate: () => ({ id: 'kiln' }),
    roleFor: () => options.role ?? 'admin',
    cronSecret: SECRET,
  })
  const call = (method: string, path: string, body?: unknown, headers: HeadersInit = {}) =>
    handle(
      new Request(`http://x${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const cron = (to = Date.now() + 60_000) =>
    call('POST', `/cron/rollouts?to=${new Date(to).toISOString()}`, undefined, {
      authorization: `Bearer ${SECRET}`,
    })
  return { store, metrics, call, cron }
}

const samples = (on: number, off: number) => ({
  environment: 'production',
  samples: [
    { flag: FLAG, variation: 'on', metric: 'client.errors', count: 200, sum: on },
    { flag: FLAG, variation: 'off', metric: 'client.errors', count: 200, sum: off },
  ],
})

describe('POST /metrics', () => {
  it('records the samples of a known flag and variation', async () => {
    const { call, metrics } = await setup()
    const r = await call('POST', '/metrics', samples(3, 1))
    expect(r.status).toBe(204)
    const totals = await metrics.totals('production', {
      flag: FLAG,
      metric: 'client.errors',
      from: new Date(Date.now() - HOUR).toISOString(),
      to: new Date(Date.now() + HOUR).toISOString(),
    })
    expect(totals).toEqual({ on: { count: 200, sum: 3 }, off: { count: 200, sum: 1 } })
  })

  it('keeps no content: only the flag, the variation, the metric, the count and the sum (FR-3)', async () => {
    const { call, metrics } = await setup()
    const kept: unknown[] = []
    const record = metrics.record.bind(metrics)
    metrics.record = async (env, s) => (kept.push(...s), record(env, s))
    const body = samples(3, 1)
    body.samples = body.samples.map(s => ({ ...s, title: 'KLN-7', login: 'joe', token: 'ghp_x' }))
    expect((await call('POST', '/metrics', body)).status).toBe(204)
    for (const s of kept as Record<string, unknown>[]) {
      expect(Object.keys(s).sort()).toEqual(['at', 'count', 'flag', 'metric', 'sum', 'variation'])
      const strings = Object.entries(s).filter(([k, v]) => k !== 'at' && typeof v === 'string')
      expect(strings.map(([, v]) => v).sort()).toEqual([FLAG, 'client.errors', s.variation].sort())
    }
  })

  it('refuses an unknown flag, an unknown variation and a bad number', async () => {
    const { call } = await setup()
    const one = (s: object) => ({
      environment: 'production',
      samples: [{ flag: FLAG, variation: 'on', metric: 'client.errors', count: 1, sum: 0, ...s }],
    })
    expect((await call('POST', '/metrics', one({ flag: 'nope' }))).status).toBe(422)
    expect((await call('POST', '/metrics', one({ variation: 'blue' }))).status).toBe(422)
    expect((await call('POST', '/metrics', one({ count: -1 }))).status).toBe(422)
    expect((await call('POST', '/metrics', one({ sum: Number.NaN }))).status).toBe(422)
    expect((await call('POST', '/metrics', one({ metric: 'Bad Name' }))).status).toBe(422)
    const many = { environment: 'production', samples: Array(501).fill(one({}).samples[0]) }
    expect((await call('POST', '/metrics', many)).status).toBe(422)
  })

  it('gives 404 when the backend has no metric store', async () => {
    const handle = createAdminApi({
      store: new MemoryStore(),
      environments: [{ name: 'production' }],
      authenticate: () => ({ id: 'kiln' }),
      roleFor: () => 'admin',
    })
    const r = await handle(
      new Request('http://x/metrics', { method: 'POST', body: JSON.stringify(samples(1, 1)) }),
    )
    expect(r.status).toBe(404)
  })
})

describe('the guard routes', () => {
  it('puts, lists with health and deletes a guard', async () => {
    const { call } = await setup()
    expect((await call('PUT', `/environments/production/guards/errors`, guard)).status).toBe(200)
    await call('POST', '/metrics', samples(30, 10))
    const list = await (await call('GET', '/environments/production/guards')).json()
    expect(list.guards).toHaveLength(1)
    expect(list.guards[0]).toMatchObject({ id: 'errors', health: { state: 'breach' } })
    expect(list.guards[0].health.variations[0]).toMatchObject({ variation: 'on', mean: 0.15 })
    expect((await call('DELETE', '/environments/production/guards/errors')).status).toBe(204)
    expect((await call('DELETE', '/environments/production/guards/errors')).status).toBe(404)
  })

  it('refuses a guard of an unknown flag or variation, and a bad limit', async () => {
    const { call } = await setup()
    const put = (g: object) =>
      call('PUT', '/environments/production/guards/errors', { ...guard, ...g })
    expect((await put({ flag: 'nope' })).status).toBe(422)
    expect((await put({ control: 'blue' })).status).toBe(422)
    // The control must be the off variation, so that a halt sets the exposure to 0.
    expect((await put({ control: 'on' })).status).toBe(422)
    expect((await put({ maxIncrease: -1 })).status).toBe(422)
    expect((await put({ action: 'kill' })).status).toBe(422)
    expect((await put({ id: 'other' })).status).toBe(422)
  })

  it('lets a viewer read the guards, and not change them', async () => {
    const { call } = await setup({ role: 'viewer' })
    expect((await call('GET', '/environments/production/guards')).status).toBe(200)
    expect((await call('PUT', '/environments/production/guards/errors', guard)).status).toBe(403)
  })
})

describe('POST /cron/rollouts', () => {
  it('needs the cron secret', async () => {
    const { call } = await setup()
    expect((await call('POST', '/cron/rollouts')).status).toBe(401)
  })

  it('halts a rollout at 25% when the errors of the variation go over the limit', async () => {
    const { call, cron, store } = await setup({ protect: true })
    await call('PUT', '/environments/production/guards/errors', guard)
    await call('POST', '/metrics', samples(30, 10))

    const r = await (await cron()).json()
    expect(r.halted).toEqual([
      { environment: 'production', flag: FLAG, guard: 'errors', variation: 'on' },
    ])
    const flag = (await store.load('production')).flags[FLAG]!
    expect(exposure(flag)).toBe(0)
    expect(flag.gates?.actors).toEqual(['user:joe'])
    const last = (await store.auditLog('production')).at(-1)!
    expect(last).toMatchObject({ action: 'rollout.halted', actor: { id: GUARDS_ACTOR } })
    expect(last.source).toBe('worker')

    // A halted flag is not halted again.
    expect((await (await cron()).json()).halted).toEqual([])
  })

  it('rolls back one step with the rollback action', async () => {
    const { call, cron, store } = await setup()
    await call('PUT', '/environments/production/guards/errors', { ...guard, action: 'rollback' })
    await call('POST', '/metrics', samples(30, 10))
    await cron()
    expect((await store.load('production')).flags[FLAG]).toEqual({ key: FLAG })
  })

  it('does not halt a new step for a breach from before the step', async () => {
    const { call, cron, metrics } = await setup({ hoursAgo: 1 })
    await call('PUT', '/environments/production/guards/errors', { ...guard, windowMinutes: 180 })
    // The step was 1 hour ago. These samples are from 90 minutes ago, inside the window.
    const at = new Date(Date.now() - 1.5 * HOUR).toISOString()
    await metrics.record(
      'production',
      samples(30, 10).samples.map(s => ({ ...s, at })),
    )
    expect((await (await cron()).json()).halted).toEqual([])
  })

  it('does not halt when the variation is inside the limit', async () => {
    const { call, cron } = await setup()
    await call('PUT', '/environments/production/guards/errors', guard)
    await call('POST', '/metrics', samples(11, 10))
    expect((await (await cron()).json()).halted).toEqual([])
  })

  it('writes rollout.completed once after 24 hours at 100% with no halt', async () => {
    const { cron, store } = await setup({ percent: 100, hoursAgo: 25 })
    expect((await (await cron(Date.now() - 2 * HOUR)).json()).completed).toEqual([])
    expect((await (await cron()).json()).completed).toEqual([
      { environment: 'production', flag: FLAG },
    ])
    const last = (await store.auditLog('production')).at(-1)!
    expect(last).toMatchObject({ action: 'rollout.completed', actor: { id: GUARDS_ACTOR } })
    expect(last.before).toEqual(last.after)
    expect((await (await cron()).json()).completed).toEqual([])
  })
})
