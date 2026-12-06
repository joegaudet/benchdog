import { describe, expect, it } from 'vitest'

import { UnsupportedPlanError, buildFilter, evaluatePlan, plan } from '../src/index.js'
import type { FilterBuilder, Resource } from '../src/index.js'
import { filterCases } from '@benchdog-ts/authz-tests'

// A builder that runs the filter in memory with SQL rules: a comparison with NULL is unknown
// (null here), and a row matches only when the filter is true.
type Sql = (row: Record<string, unknown>) => boolean | null
const sql: FilterBuilder<Sql> = {
  always: () => () => true,
  never: () => () => false,
  and: parts => row => {
    const v = parts.map(p => p(row))
    return v.includes(false) ? false : v.includes(null) ? null : true
  },
  or: parts => row => {
    const v = parts.map(p => p(row))
    return v.includes(true) ? true : v.includes(null) ? null : false
  },
  compare: (field, op, value) => row => {
    const x = row[field] ?? null
    if (op === 'isNull') return x === null
    if (op === 'notNull') return x !== null
    if (x === null) return null
    const list = value as unknown[]
    switch (op) {
      case 'eq':
        return x === value
      case 'ne':
        return x !== value
      case 'in':
        return list.includes(x)
      case 'notIn':
        return !list.includes(x)
      case 'lt':
        return (x as number) < (value as number)
      case 'lte':
        return (x as number) <= (value as number)
      case 'gt':
        return (x as number) > (value as number)
      case 'gte':
        return (x as number) >= (value as number)
    }
  },
}

const columns = {
  'resource.id': 'id',
  'resource.tenant': 'tenant',
  'resource.attributes.ownerId': 'ownerId',
  'resource.attributes.amount': 'amount',
  'resource.attributes.team': 'team',
  'resource.attributes.archived': 'archived',
  'resource.attributes.visibility': 'visibility',
}
const row = (r: Resource) => ({ id: r.id, tenant: r.tenant, ...r.attributes })

describe('buildFilter, with SQL null rules', () => {
  for (const c of filterCases((v, policy) =>
    plan(policy, v.principal, v.action, v.kind, v.context),
  )) {
    it(c.name, () => {
      const f = buildFilter(c.plan, columns, sql)
      expect(c.resources.filter(r => f(row(r)) === true).map(r => r.id)).toEqual(c.matches)
      expect(c.resources.filter(r => evaluatePlan(c.plan, r)).map(r => r.id)).toEqual(c.matches)
    })
  }

  it('throws UnsupportedPlanError for a field with no column, or two fields', () => {
    expect(() =>
      buildFilter({ condition: { eq: [{ ref: 'resource.attributes.x' }, 1] } }, columns, sql),
    ).toThrow(UnsupportedPlanError)
    expect(() =>
      buildFilter(
        { condition: { eq: [{ ref: 'resource.id' }, { ref: 'resource.tenant' }] } },
        columns,
        sql,
      ),
    ).toThrow(UnsupportedPlanError)
    expect(() =>
      buildFilter({ condition: { in: ['x', { ref: 'resource.attributes.team' }] } }, columns, sql),
    ).toThrow(UnsupportedPlanError)
  })
})
