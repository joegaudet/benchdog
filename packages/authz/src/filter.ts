import type { Condition, Operand, QueryPlan } from './types.js'
import { UnsupportedPlanError } from './types.js'

/** The comparisons that a filter builder makes. */
export type FilterOp =
  'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte' | 'in' | 'notIn' | 'isNull' | 'notNull'

/** Makes the filter of one ORM or query builder (Prisma `where`, Drizzle `SQL`). */
export interface FilterBuilder<T> {
  always(): T
  never(): T
  and(parts: T[]): T
  or(parts: T[]): T
  /** `value` is a scalar for eq, ne and the comparisons, and a list for in and notIn. */
  compare(field: string, op: FilterOp, value?: unknown): T
}

/** The column for each reference: `resource.id`, `resource.tenant`, `resource.attributes.<key>`. */
export type FilterFields = Record<string, string> | ((ref: string) => string | undefined)

type Scalar = string | number | boolean | null
const isRef = (x: Operand): x is { ref: string } =>
  typeof x === 'object' && x !== null && !Array.isArray(x)
const FLIP = { lt: 'gt', lte: 'gte', gt: 'lt', gte: 'lte' } as const
const NEGATE = { lt: 'gte', lte: 'gt', gt: 'lte', gte: 'lt' } as const

/**
 * Turns a query plan (SPEC 11.7) into a filter. The negations go down to the comparisons, and
 * each comparison gets the SQL form that gives the SPEC 11.3 result for a NULL column: a
 * missing value is null, `ne` and `not` are true for null, and a comparison is false for null.
 * Throws `UnsupportedPlanError` for a reference with no column, a comparison of two columns, or
 * `in` with a column as the list. Then the host must check each record.
 */
export function buildFilter<T>(plan: QueryPlan, fields: FilterFields, b: FilterBuilder<T>): T {
  if (plan === 'always') return b.always()
  if (plan === 'never') return b.never()
  const column = (ref: string): string => {
    const c = typeof fields === 'function' ? fields(ref) : fields[ref]
    if (!c) throw new UnsupportedPlanError(`No column for ${ref}: the plan cannot be a filter.`)
    return c
  }
  const or = (parts: T[]) =>
    parts.length === 0 ? b.never() : parts.length === 1 ? parts[0]! : b.or(parts)
  const and = (parts: T[]) =>
    parts.length === 0 ? b.always() : parts.length === 1 ? parts[0]! : b.and(parts)

  const atom = (op: string, x: Operand, y: Operand, positive: boolean): T => {
    if (!isRef(x) && !isRef(y))
      throw new UnsupportedPlanError('A comparison of two values is not a filter.')
    if (isRef(x) && isRef(y))
      throw new UnsupportedPlanError('A comparison of two columns is not a filter.')
    if (op === 'in') {
      if (!isRef(x))
        throw new UnsupportedPlanError('`in` with a column as the list is not a filter.')
      const f = column(x.ref)
      if (!Array.isArray(y)) return positive ? b.never() : b.always()
      const values = (y as Scalar[]).filter(v => v !== null)
      const hasNull = values.length !== y.length
      if (positive)
        return or([
          ...(values.length ? [b.compare(f, 'in', values)] : []),
          ...(hasNull ? [b.compare(f, 'isNull')] : []),
        ])
      if (hasNull)
        return and([
          ...(values.length ? [b.compare(f, 'notIn', values)] : []),
          b.compare(f, 'notNull'),
        ])
      return values.length
        ? or([b.compare(f, 'notIn', values), b.compare(f, 'isNull')])
        : b.always()
    }
    // The column on the left.
    let o = op
    let ref = x as { ref: string }
    let value = y as Scalar | Scalar[]
    if (!isRef(x)) {
      ref = y as { ref: string }
      value = x as Scalar | Scalar[]
      if (op in FLIP) o = FLIP[op as keyof typeof FLIP]
    }
    const f = column(ref.ref)
    if (Array.isArray(value)) throw new UnsupportedPlanError('A list value is not a filter.')
    if (o === 'eq' || o === 'ne') {
      const equal = (o === 'eq') === positive
      if (value === null) return b.compare(f, equal ? 'isNull' : 'notNull')
      return equal
        ? b.compare(f, 'eq', value)
        : or([b.compare(f, 'ne', value), b.compare(f, 'isNull')])
    }
    // lt, lte, gt, gte: false for a value that is not a number (SPEC 11.3).
    if (typeof value !== 'number') return positive ? b.never() : b.always()
    const cmp = o as keyof typeof NEGATE
    if (positive) return b.compare(f, cmp, value)
    return or([b.compare(f, NEGATE[cmp], value), b.compare(f, 'isNull')])
  }

  const walk = (c: Condition, positive: boolean): T => {
    if (typeof c === 'boolean') return c === positive ? b.always() : b.never()
    const op = Object.keys(c)[0]!
    if (op === 'not') return walk((c as { not: Condition }).not, !positive)
    if (op === 'and' || op === 'or') {
      const parts = (c as Record<string, Condition[]>)[op]!.map(x => walk(x, positive))
      return (op === 'and') === positive ? and(parts) : or(parts)
    }
    const [x, y] = (c as Record<string, [Operand, Operand]>)[op]!
    return atom(op, x, y, positive)
  }
  return walk(plan.condition, true)
}
