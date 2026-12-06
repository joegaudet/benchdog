import { decisionFor, evalCondition, patternMatches, planFromRows } from '@benchdog-ts/authz'
import type {
  Condition,
  Context,
  Decision,
  DecisionRow,
  Policy,
  PolicyEngine,
  Principal,
  Resource,
} from '@benchdog-ts/authz'
import { newEnforcer, newModelFromString } from 'casbin'
import type { Enforcer } from 'casbin'

/**
 * The default model (SPEC 11.5 in Casbin). The policy rows are in decision order, and the
 * priority effect lets the first matched row decide. `bdSubject` reads the roles and the
 * permissions of the principal at check time. `bdWhen` evaluates the ABAC condition of a rule.
 */
export const defaultModelText = `
[request_definition]
r = sub, obj, perm, ctx

[policy_definition]
p = priority, sub, perm, eft

[policy_effect]
e = priority(p.eft) || deny

[matchers]
m = keyMatch(r.perm, p.perm) && bdSubject(r.sub, p.sub, r.perm) && bdWhen(p.sub, r.sub, r.obj, r.ctx)
`

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const pad = (n: number) => String(n).padStart(6, '0')

/**
 * The Casbin policy rows for a Benchdog policy: deny rules, then roles, then one row for the
 * direct permissions, then allow rules. Each group is in sorted order (SPEC 11.5).
 */
export function policyRows(policy: Policy): string[][] {
  const rows: [string, string, string][] = []
  const rules = (effect: 'allow' | 'deny') =>
    [...policy.rules]
      .filter(r => r.effect === effect)
      .sort((a, b) => byCodePoint(a.name, b.name))
      .forEach(r => r.permissions.forEach(p => rows.push([`rule:${r.name}`, p, effect])))
  rules('deny')
  for (const role of Object.keys(policy.roles).sort(byCodePoint)) {
    for (const p of policy.roles[role]!.permissions) rows.push([`role:${role}`, p, 'allow'])
  }
  rows.push(['permission', '*', 'allow'])
  rules('allow')
  return rows.map((row, i) => [pad(i), ...row])
}

export interface CasbinEngineOptions {
  /** A Casbin model to use in place of the default. It must keep the request shape. */
  model?: string
}

/** The Casbin engine adapter. The model runs in process (decision 7). */
export function casbinEngine(policy: Policy, options: CasbinEngineOptions = {}): PolicyEngine {
  const conditions = new Map<string, Condition>(policy.rules.map(r => [`rule:${r.name}`, r.when]))
  const enforcer: Promise<Enforcer> = (async () => {
    const e = await newEnforcer(newModelFromString(options.model ?? defaultModelText))
    await e.addFunction('bdSubject', (sub: Principal, psub: string, perm: string) => {
      if (psub.startsWith('role:')) return sub.roles.includes(psub.slice(5))
      if (psub === 'permission') return (sub.permissions ?? []).some(p => patternMatches(p, perm))
      return true
    })
    await e.addFunction('bdWhen', (psub: string, sub: Principal, obj: Resource, ctx: Context) => {
      const when = conditions.get(psub)
      return (
        when === undefined || evalCondition(when, { principal: sub, resource: obj, context: ctx })
      )
    })
    // In reverse: node-casbin 5.51 inserts a row with the highest priority so far before the
    // last row (`splice(-1)`). A row with a lower priority goes to the front, which is correct.
    await e.addPolicies(policyRows(policy).reverse())
    return e
  })()

  const directPermission = (p: Principal, perm: string) =>
    [...(p.permissions ?? [])].filter(x => patternMatches(x, perm)).sort(byCodePoint)[0]!

  async function check(
    p: Principal,
    action: string,
    r: Resource,
    ctx: Context = {},
  ): Promise<Decision> {
    const perm = `${r.kind}.${action}`
    // The explain value is the one policy row that decided, or an empty list.
    const [, row] = await (await enforcer).enforceEx(p, r, perm, ctx)
    if (row.length === 0) return decisionFor(undefined)
    const [, sub, , eft] = row as [string, string, string, 'allow' | 'deny']
    const [step, name] =
      sub === 'permission'
        ? (['permission', directPermission(p, perm)] as const)
        : sub.startsWith('role:')
          ? (['role', sub.slice(5)] as const)
          : ([eft, sub.slice(5)] as const)
    return decisionFor({ step, name, allow: eft === 'allow', when: true })
  }

  return {
    check,
    checkMany: (p, checks, ctx) =>
      Promise.all(checks.map(c => check(p, c.action, c.resource, ctx))),
    // The plan comes from the filtered policy: the rows that match the permission and the
    // subject, in priority order, with their conditions (SPEC 11.7).
    async plan(p, action, kind, ctx = {}) {
      const perm = `${kind}.${action}`
      const rows: DecisionRow[] = []
      for (const [, sub, pattern, eft] of (await (await enforcer).getPolicy()) as string[][]) {
        if (!patternMatches(pattern!, perm)) continue
        if (sub!.startsWith('role:') && !p.roles.includes(sub!.slice(5))) continue
        if (sub === 'permission') {
          const name = [...(p.permissions ?? [])]
            .filter(x => patternMatches(x, perm))
            .sort(byCodePoint)[0]
          if (name !== undefined) rows.push({ step: 'permission', name, allow: true, when: true })
          continue
        }
        const when = conditions.get(sub!) ?? true
        const step = sub!.startsWith('role:') ? 'role' : (eft as 'allow' | 'deny')
        rows.push({ step, name: sub!.slice(5), allow: eft === 'allow', when })
      }
      return planFromRows(rows, p, ctx)
    },
  }
}
