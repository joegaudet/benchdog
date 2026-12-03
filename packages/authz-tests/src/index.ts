import { readFileSync } from 'node:fs'

import { UnsupportedPlanError, evaluatePlan } from '@benchdog-ts/authz'
import type {
  Context,
  Decision,
  Grant,
  Policy,
  PolicyEngine,
  Principal,
  QueryPlan,
  Resource,
} from '@benchdog-ts/authz'
import { describe, expect, it } from 'vitest'

const spec = new URL('../../../spec/', import.meta.url)

/** Reads a file in `spec/vectors/authz/`. */
export function authzVectors<T>(name: 'decide' | 'plan' | 'merge' | 'claims'): T {
  return JSON.parse(readFileSync(new URL(`vectors/authz/${name}.json`, spec), 'utf8')) as T
}

export interface DecideCase {
  name: string
  principal: Principal
  action: string
  resource: Resource
  context: Context
  expect: Decision
  unsupported?: string[]
}

export interface PlanCase {
  name: string
  principal: Principal
  action: string
  kind: string
  context: Context
  resources: Resource[]
  expect: { plan: 'always' | 'never' | 'condition'; matches: string[] }
  unsupported?: string[]
}

export interface EngineVectorOptions {
  /** The engine name in the `unsupported` lists of the vectors. */
  engine: string
  /** False when the engine cannot report the deciding rule (SPEC 11.5). */
  reportsPolicy?: boolean
}

/** The kind of a plan: `always`, `never` or `condition`. */
export const planKind = (plan: QueryPlan): 'always' | 'never' | 'condition' =>
  typeof plan === 'string' ? plan : 'condition'

/**
 * Runs the `decide` and `plan` vectors against an engine. `makeEngine` gets the policy of the
 * vector file. A case that names the engine in `unsupported` MUST throw.
 */
export function engineVectors(
  name: string,
  makeEngine: (policy: Policy) => Promise<PolicyEngine> | PolicyEngine,
  options: EngineVectorOptions,
): void {
  const decide = authzVectors<{ policy: Policy; cases: DecideCase[] }>('decide')
  const plan = authzVectors<{ policy: Policy; cases: PlanCase[] }>('plan')
  const reportsPolicy = options.reportsPolicy ?? true

  describe(`${name}: spec/vectors/authz/decide.json`, () => {
    const engine = Promise.resolve().then(() => makeEngine(decide.policy))
    for (const c of decide.cases) {
      it(c.name, async () => {
        const e = await engine
        if (c.unsupported?.includes(options.engine)) {
          await expect(e.check(c.principal, c.action, c.resource, c.context)).rejects.toThrow()
          return
        }
        const got = await e.check(c.principal, c.action, c.resource, c.context)
        const { trace: _trace, ...decision } = got
        if (reportsPolicy) expect(decision).toEqual(c.expect)
        else
          expect({ allow: got.allow, reason: got.reason }).toEqual({
            allow: c.expect.allow,
            reason: c.expect.reason,
          })
      })
    }

    it('checkMany gives the same decisions in order', async () => {
      const e = await engine
      const cases = decide.cases.filter(
        c => !c.unsupported?.includes(options.engine) && Object.keys(c.context).length === 0,
      )
      const principal = cases[0]!.principal
      const same = cases.filter(c => JSON.stringify(c.principal) === JSON.stringify(principal))
      const got = await e.checkMany(
        principal,
        same.map(c => ({ action: c.action, resource: c.resource })),
        {},
      )
      expect(got.map(d => d.allow)).toEqual(same.map(c => c.expect.allow))
    })
  })

  describe(`${name}: spec/vectors/authz/plan.json`, () => {
    const engine = Promise.resolve().then(() => makeEngine(plan.policy))
    for (const c of plan.cases) {
      it(c.name, async () => {
        const e = await engine
        if (c.unsupported?.includes(options.engine)) {
          // By name: the test and the adapter can load different copies of the class.
          await expect(e.plan(c.principal, c.action, c.kind, c.context)).rejects.toMatchObject({
            name: UnsupportedPlanError.name,
          })
          return
        }
        const got = await e.plan(c.principal, c.action, c.kind, c.context)
        if (c.expect.plan !== 'condition') expect(planKind(got)).toBe(c.expect.plan)
        const matches = c.resources.filter(r => evaluatePlan(got, r)).map(r => r.id)
        expect(matches).toEqual(c.expect.matches)
      })
    }
  })
}

export interface ClaimsCase {
  name: string
  idp: string
  config?: Record<string, unknown>
  claims: Record<string, unknown>
  expect: Principal
}

/**
 * Runs the `claims` vectors of one IdP against a claim mapper (SPEC 11.8). `map` gets the raw
 * claims and the `config` of the case.
 */
export function claimsVectors(
  idp: string,
  map: (claims: Record<string, unknown>, config: Record<string, unknown>) => Principal,
): void {
  const doc = authzVectors<{ cases: ClaimsCase[] }>('claims')
  const cases = doc.cases.filter(c => c.idp === idp)
  describe(`${idp}: spec/vectors/authz/claims.json`, () => {
    it('has cases', () => expect(cases.length).toBeGreaterThan(0))
    for (const c of cases) it(c.name, () => expect(map(c.claims, c.config ?? {})).toEqual(c.expect))
  })
}

/** The parts of an authz store (SPEC 11.10) that the store contract tests. */
export interface StoreUnderTest {
  grantsFor(subject: string): Promise<Grant[]>
  grant(grant: Grant, audit?: AuditInputLike): Promise<void>
  revoke(grant: Grant, audit?: AuditInputLike): Promise<void>
  list(): Promise<Grant[]>
  roles(): Promise<Record<string, { permissions: string[]; description?: string }>>
  putRole(
    name: string,
    role: { permissions: string[]; description?: string },
    audit?: AuditInputLike,
  ): Promise<void>
  deleteRole(name: string, audit?: AuditInputLike): Promise<void>
  auditLog(): Promise<
    {
      seq: number
      action: string
      environment: string
      before?: unknown
      after?: unknown
      actor: { id: string }
    }[]
  >
}

interface AuditInputLike {
  actor: { id: string; name?: string }
  source: 'dashboard' | 'api' | 'cli' | 'code' | 'worker' | 'external'
  reason?: string
}

/**
 * The authz store contract (SPEC 11.10): grants, roles and the audit chain. `makeStore` gives a
 * new, empty store each time. `verify` checks the hash chain (`verifyAuthzAuditChain`).
 */
export function authzStoreContract(
  name: string,
  makeStore: () => Promise<StoreUnderTest>,
  verify: (entries: never[]) => Promise<{ valid: boolean }>,
): void {
  const by: AuditInputLike = {
    actor: { id: 'user:1', name: 'Ana' },
    source: 'dashboard',
    reason: 'test',
  }
  const g = (over: Partial<Grant> = {}): Grant => ({ subject: 'u1', role: 'viewer', ...over })

  describe(`${name}: authz store contract`, () => {
    it('keeps grants of each scope, and gives them by subject', async () => {
      const store = await makeStore()
      await store.grant(g(), by)
      await store.grant(g({ tenant: 't1', role: 'admin' }), by)
      await store.grant(g({ resource: { kind: 'invoice', id: 'i1' }, effect: 'deny' }), by)
      await store.grant(g({ subject: 'u2' }), by)
      const got = await store.grantsFor('u1')
      expect(got).toHaveLength(3)
      expect(got).toContainEqual(expect.objectContaining({ role: 'admin', tenant: 't1' }))
      expect(got).toContainEqual(
        expect.objectContaining({ effect: 'deny', resource: { kind: 'invoice', id: 'i1' } }),
      )
      expect(await store.list()).toHaveLength(4)
    })

    it('does not keep the same grant twice, and revokes one grant', async () => {
      const store = await makeStore()
      await store.grant(g(), by)
      await store.grant({ ...g(), effect: 'allow' }, by)
      await store.grant(g({ tenant: 't1' }), by)
      expect(await store.grantsFor('u1')).toHaveLength(2)
      await store.revoke(g(), by)
      expect(await store.grantsFor('u1')).toEqual([expect.objectContaining({ tenant: 't1' })])
    })

    it('keeps, changes and deletes roles', async () => {
      const store = await makeStore()
      await store.putRole('auditor', { permissions: ['invoice.read'] }, by)
      await store.putRole(
        'auditor',
        { permissions: ['invoice.read', 'audit.*'], description: 'Reads' },
        by,
      )
      await store.putRole('ops', { permissions: ['*'] }, by)
      expect(await store.roles()).toEqual({
        auditor: { permissions: ['invoice.read', 'audit.*'], description: 'Reads' },
        ops: { permissions: ['*'] },
      })
      await store.deleteRole('ops', by)
      expect(Object.keys(await store.roles())).toEqual(['auditor'])
    })

    it('writes one audit entry for each change, in a valid chain', async () => {
      const store = await makeStore()
      await store.putRole('auditor', { permissions: ['invoice.read'] }, by)
      await store.putRole('auditor', { permissions: ['audit.*'] }, by)
      await store.grant(g({ role: 'auditor' }), by)
      await store.grant(g({ role: 'auditor' }), by)
      await store.revoke(g({ role: 'auditor' }), by)
      await store.revoke(g({ role: 'auditor' }), by)
      await store.deleteRole('auditor', by)
      const log = await store.auditLog()
      expect(log.map(e => e.action)).toEqual([
        'authz.role.create',
        'authz.role.update',
        'authz.grant.create',
        'authz.grant.delete',
        'authz.role.delete',
      ])
      expect(log.every(e => e.environment === 'authz' && e.actor.id === 'user:1')).toBe(true)
      expect(log[2]!.after).toEqual({ subject: 'u1', role: 'auditor', effect: 'allow' })
      expect(log[1]!.before).toEqual({ name: 'auditor', permissions: ['invoice.read'] })
      expect(await verify(log as never[])).toEqual({ valid: true })
    })

    it('gives a gapless, valid chain under concurrent changes', async () => {
      const store = await makeStore()
      await Promise.all(
        Array.from({ length: 8 }, (_, i) => store.grant(g({ subject: `c${i}` }), by)),
      )
      const log = await store.auditLog()
      expect(log.map(e => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
      expect(await verify(log as never[])).toEqual({ valid: true })
      expect(await store.list()).toHaveLength(8)
    })
  })
}
