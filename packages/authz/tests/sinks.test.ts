import { describe, expect, it } from 'vitest'

import { createAuthz, memoryEngine, policyWithStoreRoles, sampledDecisions } from '../src/index.js'
import type { DecisionEvent, Principal } from '../src/index.js'

const policy = { roles: { viewer: { permissions: ['doc.read'] } }, rules: [] }
const val: Principal = { id: 'val', kind: 'user', roles: ['viewer'], attributes: {} }
const doc = { kind: 'doc', id: 'd1', attributes: {} }

describe('sampledDecisions', () => {
  it('sends each denial up to the limit for each second, and a sample of the allows', async () => {
    const sent: DecisionEvent[] = []
    let now = 0
    const onDecision = sampledDecisions(e => sent.push(e), {
      denialsPerSecond: 2,
      allowRate: 0,
      clock: () => now,
    })
    const authz = createAuthz({ engine: memoryEngine(policy), onDecision })
    await authz.can(val, 'read', doc)
    for (let i = 0; i < 5; i++) await authz.can(val, 'delete', doc)
    expect(sent.map(e => e.decision.reason)).toEqual(['NO_MATCH', 'NO_MATCH'])
    now = 1000
    await authz.can(val, 'delete', doc)
    expect(sent).toHaveLength(3)
  })

  it('sends all the allows with allowRate 1', async () => {
    const sent: DecisionEvent[] = []
    const authz = createAuthz({
      engine: memoryEngine(policy),
      onDecision: sampledDecisions(e => sent.push(e), { allowRate: 1 }),
    })
    await authz.can(val, 'read', doc)
    expect(sent).toHaveLength(1)
  })
})

describe('tracing (OpenTelemetry)', () => {
  it('makes one span for each check, with the decision', async () => {
    const spans: { name: string; attributes: Record<string, unknown>; ended: boolean }[] = []
    const tracer = {
      startSpan(
        name: string,
        options?: { attributes?: Record<string, string | number | boolean> },
      ) {
        const span = {
          name,
          attributes: { ...options?.attributes } as Record<string, unknown>,
          ended: false,
        }
        spans.push(span)
        return {
          setAttribute: (k: string, v: string | number | boolean) => void (span.attributes[k] = v),
          end: () => void (span.ended = true),
        }
      },
    }
    const authz = createAuthz({ engine: memoryEngine(policy), tracer })
    await authz.can(val, 'read', doc)
    expect(spans).toEqual([
      {
        name: 'benchdog.authz.check',
        attributes: {
          'benchdog.authz.action': 'read',
          'benchdog.authz.resource.kind': 'doc',
          'benchdog.authz.principal.kind': 'user',
          'benchdog.authz.allow': true,
          'benchdog.authz.reason': 'ALLOW',
          'benchdog.authz.policy': 'role:viewer',
        },
        ended: true,
      },
    ])
  })
})

describe('policyWithStoreRoles', () => {
  it('adds the store roles, and a store role takes the place of a code role (SPEC 11.10)', () => {
    expect(
      policyWithStoreRoles(policy, {
        viewer: { permissions: ['doc.*'] },
        ops: { permissions: ['*'] },
      }),
    ).toEqual({
      roles: { viewer: { permissions: ['doc.*'] }, ops: { permissions: ['*'] } },
      rules: [],
    })
  })
})
