import { UnsupportedPlanError, combine, negate } from '@benchdog-ts/authz'
import type { Condition, Operand } from '@benchdog-ts/authz'

/** A term of the OPA AST, as the Compile API gives it. */
export interface Term {
  type: string
  value: unknown
}

export interface Expr {
  index: number
  negated?: boolean
  terms: Term | Term[]
}

export interface SupportRule {
  head: { name: string; value?: Term }
  body: Expr[]
}

/** The response of `POST /v1/compile`. */
export interface CompileResult {
  result: {
    queries?: Expr[][]
    support?: { package: { path: Term[] }; rules: SupportRule[] }[]
  }
}

type Scalar = string | number | boolean | null
type Value = Operand | { var: string }

const unsupported = (what: string) =>
  new UnsupportedPlanError(`OPA: the plan has ${what}, which a query plan cannot hold.`)

const refParts = (t: Term): string[] | undefined =>
  t.type === 'ref' ? (t.value as Term[]).map(p => String(p.value)) : undefined

const opName = (t: Term) => refParts(t)?.join('.') ?? ''

const isVar = (x: Value): x is { var: string } =>
  typeof x === 'object' && x !== null && !Array.isArray(x) && 'var' in x

/** `input.resource...` as a reference of SPEC 11.3. */
function resourceRef(parts: string[]): Operand {
  const [input, resource, ...rest] = parts
  const path = rest.join('.')
  if (input === 'input' && resource === 'resource' && /^(id|tenant|attributes\.[^.]+)$/.test(path))
    return { ref: `resource.${path}` }
  throw unsupported(`the reference ${parts.join('.')}`)
}

function scalar(t: Term): Scalar | undefined {
  if (t.type === 'null') return null
  if (t.type === 'string' || t.type === 'number' || t.type === 'boolean') return t.value as Scalar
  return undefined
}

/** Translates the result of a partial evaluation (unknown `input.resource`) to a condition. */
export function conditionFromCompile(compiled: CompileResult): Condition {
  const support = new Map<string, SupportRule[]>()
  for (const mod of compiled.result.support ?? []) {
    const pkg = mod.package.path.map(p => String(p.value)).join('.')
    for (const rule of mod.rules) {
      const name = `${pkg}.${rule.head.name}`
      support.set(name, [...(support.get(name) ?? []), rule])
    }
  }

  function bodies(list: Expr[][]): Condition {
    return combine(
      'or',
      list.map(b => body(b)),
    )
  }

  function body(exprs: Expr[]): Condition {
    const bound = new Map<string, Value>()
    const binders = new Set<Expr>()
    const value = (t: Term): Value => {
      const s = scalar(t)
      if (s !== undefined) return s
      if (t.type === 'var') return bound.get(String(t.value)) ?? { var: String(t.value) }
      if (t.type === 'array') {
        const items = (t.value as Term[]).map(scalar)
        if (items.every(x => x !== undefined)) return items as Scalar[]
        throw unsupported('a list that is not of literals')
      }
      if (t.type === 'ref') return resourceRef(refParts(t)!)
      if (t.type === 'call') {
        const [f, obj, key, dflt] = t.value as Term[]
        const parts = refParts(obj!)
        if (
          opName(f!) === 'object.get' &&
          parts &&
          scalar(dflt!) === null &&
          key!.type === 'string'
        )
          return resourceRef([...parts, String(key!.value)])
      }
      throw unsupported(`the term ${JSON.stringify(t)}`)
    }
    // First, the variables that an expression binds (`x = term`, or a call with an output).
    for (const e of exprs) {
      if (!Array.isArray(e.terms) || e.negated) continue
      const [f, ...args] = e.terms
      const name = opName(f!)
      const out =
        name === 'object.get' && args.length === 4
          ? ([args[3]!, { type: 'call', value: [f!, ...args.slice(0, 3)] }] as const)
          : (name === 'eq' || name === 'equal' || name === 'assign') && args.length === 2
            ? ([args[0]!, args[1]!] as const)
            : undefined
      if (!out) continue
      for (const [x, y] of [out, [out[1], out[0]] as const])
        if (x.type === 'var' && y.type !== 'var' && !bound.has(String(x.value))) {
          bound.set(String(x.value), value(y))
          binders.add(e)
        }
    }

    const guards: { op: string; x: Value }[] = []
    const parts: Condition[] = []
    for (const e of exprs) {
      if (binders.has(e)) continue
      const c = expr(e, value, guards)
      if (c !== undefined) parts.push(e.negated ? negate(c) : c)
    }
    // A type guard is not needed when a comparison on the same value is in the body: the
    // comparisons of SPEC 11.3 are false for other types.
    for (const g of guards) {
      const key = JSON.stringify(g.x)
      const kept = parts.some(p => {
        const [name, args] = Object.entries(p as object)[0] ?? []
        if (!Array.isArray(args)) return false
        if (g.op === 'is_array') return name === 'in' && JSON.stringify(args[1]) === key
        return (
          ['lt', 'lte', 'gt', 'gte'].includes(name!) && args.some(a => JSON.stringify(a) === key)
        )
      })
      if (kept) continue
      if (g.op === 'is_number' && !isVar(g.x)) {
        parts.push({ or: [{ lt: [g.x, 0] }, { gte: [g.x, 0] }] })
        continue
      }
      throw unsupported(`a type test (${g.op})`)
    }
    return combine('and', parts)
  }

  function expr(
    e: Expr,
    value: (t: Term) => Value,
    guards: { op: string; x: Value }[],
  ): Condition | undefined {
    if (!Array.isArray(e.terms)) {
      const t = e.terms
      if (t.type === 'boolean') return t.value as boolean
      const rules = support.get(refParts(t)?.join('.') ?? '')
      if (!rules) throw unsupported(`the term ${JSON.stringify(t)}`)
      return bodies(rules.map(r => r.body))
    }
    const [f, ...args] = e.terms
    const name = opName(f!)
    const operands = (): [Operand, Operand] => {
      const [a, b] = args.slice(0, 2).map(value)
      if (isVar(a!) || isVar(b!)) throw unsupported('a free variable')
      return [a!, b!]
    }
    switch (name) {
      case 'eq':
      case 'equal':
      case 'assign':
      case 'object.get': {
        if (name === 'object.get') {
          const out = value(args[3]!)
          if (isVar(out)) return undefined
          return { eq: [value({ type: 'call', value: [f!, ...args.slice(0, 3)] }) as Operand, out] }
        }
        const [a, b] = args.map(value)
        if (isVar(a!) || isVar(b!)) return undefined
        return { eq: [a!, b!] }
      }
      case 'neq':
        return { ne: operands() }
      case 'lt':
      case 'lte':
      case 'gt':
      case 'gte':
        return { [name]: operands() } as Condition
      case 'internal.member_2':
        return { in: operands() }
      case 'is_number':
      case 'is_array': {
        const x = value(args[0]!)
        if (e.negated) {
          if (name === 'is_number' && !isVar(x)) return { or: [{ lt: [x, 0] }, { gte: [x, 0] }] }
          throw unsupported(`a type test (${name})`)
        }
        guards.push({ op: name, x })
        return undefined
      }
    }
    throw unsupported(`the built-in ${name}`)
  }

  return bodies(compiled.result.queries ?? [])
}
