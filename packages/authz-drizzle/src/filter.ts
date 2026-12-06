import { buildFilter } from '@benchdog-ts/authz'
import type { QueryPlan } from '@benchdog-ts/authz'
import {
  and,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from 'drizzle-orm'
import type { Column, SQL } from 'drizzle-orm'

/**
 * Turns a query plan (`authz.scope(...)`) into a Drizzle `where` (A7). `columns` names the
 * column of each reference: `{ 'resource.id': invoices.id, 'resource.attributes.ownerId':
 * invoices.ownerId }`. The null rules of SPEC 11.3 hold (a missing value is null). Throws
 * `UnsupportedPlanError` when the plan cannot be a filter; then check each record.
 */
export function planToDrizzleWhere(plan: QueryPlan, columns: Record<string, Column>): SQL {
  const byName = new Map(Object.entries(columns).map(([ref], i) => [`c${i}`, ref]))
  const refOf = new Map([...byName].map(([name, ref]) => [ref, name]))
  return buildFilter<SQL>(plan, ref => refOf.get(ref), {
    always: () => sql`1 = 1`,
    never: () => sql`1 = 0`,
    and: parts => and(...parts) ?? sql`1 = 1`,
    or: parts => or(...parts) ?? sql`1 = 0`,
    compare: (name, op, value) => {
      const c = columns[byName.get(name)!]!
      switch (op) {
        case 'eq':
          return eq(c, value)
        case 'ne':
          return ne(c, value)
        case 'lt':
          return lt(c, value)
        case 'lte':
          return lte(c, value)
        case 'gt':
          return gt(c, value)
        case 'gte':
          return gte(c, value)
        case 'in':
          return inArray(c, value as unknown[])
        case 'notIn':
          return notInArray(c, value as unknown[])
        case 'isNull':
          return isNull(c)
        case 'notNull':
          return isNotNull(c)
      }
    },
  })
}
