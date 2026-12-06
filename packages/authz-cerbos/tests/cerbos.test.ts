import { UnsupportedPlanError } from '@benchdog-ts/authz'
import type { Policy } from '@benchdog-ts/authz'
import { describe, expect, it } from 'vitest'

import { actionOf, cerbosPolicies, conditionCel, conditionFromPlan } from '../src/index.js'
import type { PlanNode } from '../src/index.js'

const policy: Policy = {
  roles: { viewer: { permissions: ['invoice.read'] }, admin: { permissions: ['*'] } },
  rules: [
    {
      name: 'big',
      effect: 'deny',
      permissions: ['invoice.*'],
      when: { gt: [{ ref: 'resource.attributes.amount' }, 10000] },
    },
    {
      name: 'own',
      effect: 'allow',
      permissions: ['invoice.read'],
      when: { eq: [{ ref: 'resource.attributes.ownerId' }, { ref: 'principal.id' }] },
    },
  ],
}

// Plan nodes in the shape of the Cerbos client (`@cerbos/http`).
const op = (operator: string, ...operands: PlanNode[]): PlanNode => ({ operator, operands })
const name = (n: string): PlanNode => ({ name: n })
const val = (value: unknown): PlanNode => ({ value }) as PlanNode
const attr = (k: string) =>
  op(
    'if',
    op('has', name(`request.resource.attr.${k}`)),
    name(`request.resource.attr.${k}`),
    val(null),
  )
const isType = (x: PlanNode, t: string) => op('eq', op('type', x), name(t))

describe('actionOf', () => {
  it('writes a permission pattern as a Cerbos action', () => {
    expect(actionOf('invoice.read')).toBe('invoice:read')
    expect(actionOf('invoice.*')).toBe('invoice:*')
    expect(actionOf('*')).toBe('*')
  })
})

describe('cerbosPolicies', () => {
  const [doc, explain] = cerbosPolicies(policy, { resourceKind: 'benchdog' })
  const rules = doc.resourcePolicy.rules

  it('is one resource policy for all kinds', () => {
    expect(doc.apiVersion).toBe('api.cerbos.dev/v1')
    expect(doc.resourcePolicy.resource).toBe('benchdog')
  })

  it('has a rule for each role, the direct permissions and each policy rule', () => {
    expect(rules.map(r => [r.effect, r.roles, r.actions])).toEqual([
      ['EFFECT_ALLOW', ['admin'], ['*']],
      ['EFFECT_ALLOW', ['viewer'], ['invoice:read']],
      ['EFFECT_ALLOW', ['*'], ['*']],
      ['EFFECT_DENY', ['*'], ['invoice:*']],
      ['EFFECT_ALLOW', ['*'], ['invoice:read']],
    ])
  })

  it('has an explain policy with one rule and an output', () => {
    expect(explain.resourcePolicy.resource).toBe('benchdog_explain')
    expect(explain.resourcePolicy.rules).toHaveLength(1)
    const output = explain.resourcePolicy.rules[0]!.output!.when.ruleActivated
    expect(output).toContain('"deny": [')
    expect(output).toContain('? "big" : ""')
  })

  it('rejects a role name that the adapter uses', () => {
    expect(() =>
      cerbosPolicies({ roles: { 'benchdog:principal': { permissions: [] } }, rules: [] }),
    ).toThrow(/benchdog:principal/)
  })
})

describe('conditionCel', () => {
  it('reads a missing value as null', () => {
    expect(conditionCel({ eq: [{ ref: 'resource.attributes.label' }, null] })).toBe(
      '((has(R.attr.label) ? R.attr.label : null) == null)',
    )
  })

  it('compares only numbers', () => {
    expect(conditionCel({ lt: [{ ref: 'context.hour' }, 17] })).toContain(
      'type((has(P.attr.bd_context.hour) ? P.attr.bd_context.hour : null)) == double',
    )
  })

  it('computes a condition of two literals now', () => {
    expect(conditionCel({ eq: ['10', 10] })).toBe('false')
    expect(conditionCel({ lt: ['a', 1] })).toBe('false')
  })

  it('rejects an attribute name that is not a CEL identifier', () => {
    expect(() => conditionCel({ eq: [{ ref: 'resource.attributes.a-b' }, 1] })).toThrow(/a-b/)
  })
})

describe('conditionFromPlan', () => {
  it('reads the "missing is null" pattern as a reference', () => {
    expect(conditionFromPlan(op('eq', attr('ownerId'), val('u1')))).toEqual({
      eq: [{ ref: 'resource.attributes.ownerId' }, 'u1'],
    })
  })

  it('drops a number guard next to a comparison', () => {
    const x = attr('amount')
    const guarded = op(
      'and',
      op('or', op('or', isType(x, 'int'), isType(x, 'uint')), isType(x, 'double')),
      op('gt', x, val(10000)),
    )
    expect(conditionFromPlan(op('not', guarded))).toEqual({
      not: { gt: [{ ref: 'resource.attributes.amount' }, 10000] },
    })
  })

  it('reads the tenant and the id', () => {
    const id = op(
      'if',
      op('eq', name('request.resource.attr.bd_has_id'), val(true)),
      name('request.resource.id'),
      val(null),
    )
    expect(
      conditionFromPlan(op('and', op('eq', attr('bd_tenant'), val('t1')), op('ne', id, val('x')))),
    ).toEqual({
      and: [{ eq: [{ ref: 'resource.tenant' }, 't1'] }, { ne: [{ ref: 'resource.id' }, 'x'] }],
    })
  })

  it('reads `in` with a list guard', () => {
    const tags = attr('tags')
    expect(conditionFromPlan(op('and', isType(tags, 'list'), op('in', val('u1'), tags)))).toEqual({
      in: ['u1', { ref: 'resource.attributes.tags' }],
    })
  })

  it('throws UnsupportedPlanError for an operator that the plan grammar does not have', () => {
    expect(() => conditionFromPlan(op('startsWith', attr('name'), val('a')))).toThrow(
      UnsupportedPlanError,
    )
  })
})
