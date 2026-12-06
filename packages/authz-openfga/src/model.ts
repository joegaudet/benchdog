import { celCondition } from '@benchdog-ts/authz'
import { TypeName } from '@openfga/sdk'
import type { Condition, Policy } from '@benchdog-ts/authz'
import type {
  Condition as FgaCondition,
  RelationReference,
  Userset,
  WriteAuthorizationModelRequest,
} from '@openfga/sdk'

/** An OpenFGA object id. `*`, `#`, `:`, `%` and spaces are not safe in an id. */
export const objectId = (id: string): string =>
  id.replace(/[%*#: ]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)

/** A reference of SPEC 11.3 as CEL on the request context. A missing value is null. */
export function refCel(path: string): string {
  const [root, ...rest] = path.split('.')
  const get = (parent: string, key: string) =>
    `dyn(${JSON.stringify(key)} in ${parent} ? ${parent}[${JSON.stringify(key)}] : null)`
  if (root === 'context' && rest.length === 1) return get('context', rest[0]!)
  if (root === 'principal' || root === 'resource') {
    if (rest.length === 1 && (rest[0] === 'id' || rest[0] === 'tenant')) return get(root, rest[0])
    if (rest.length === 2 && rest[0] === 'attributes') return get(`${root}.attributes`, rest[1]!)
  }
  throw new Error(`Authz: "${path}" is not a reference of SPEC 11.3.`)
}

/** True when a condition reads the resource. */
export function readsResource(c: Condition): boolean {
  const walk = (x: unknown): boolean => {
    if (Array.isArray(x)) return x.some(walk)
    if (typeof x !== 'object' || x === null) return false
    if ('ref' in x && typeof x.ref === 'string') return x.ref.startsWith('resource.')
    return Object.values(x).some(walk)
  }
  return walk(c)
}

const MAP_ANY = {
  type_name: TypeName.Map,
  generic_types: [{ type_name: TypeName.Any }],
}

/** The chain from a permission to the patterns that match it (SPEC 11.1), as `parent` tuples. */
export function patternChain(permission: string): TupleKey[] {
  const parts = permission.split('.')
  const patterns = [permission]
  for (let n = parts.length - 1; n >= 1; n--) patterns.push(`${parts.slice(0, n).join('.')}.*`)
  patterns.push('*')
  const out: TupleKey[] = []
  for (let i = 1; i < patterns.length; i++)
    out.push({
      user: `permission:${objectId(patterns[i]!)}`,
      relation: 'parent',
      object: `permission:${objectId(patterns[i - 1]!)}`,
    })
  return out
}

/** A tuple key of the OpenFGA API. */
export interface TupleKey {
  user: string
  relation: string
  object: string
  condition?: { name: string }
}

export interface OpenFgaModel {
  /** The authorization model (JSON, schema 1.1). */
  model: WriteAuthorizationModelRequest
  /** The tuples of the policy: role permissions and rules. The sync writes them. */
  tuples: TupleKey[]
}

/**
 * The default model (SPEC 11.5) for OpenFGA, and the policy as tuples.
 *
 * - `role:<name>#assignee` has the permission patterns of the role (`granted`).
 * - Each rule is an object `rule:<n>`. `user:*` is `active` on it with a CEL condition. The rule
 *   is `granted` or `denied` on its permission patterns.
 * - A permission pattern is a `permission` object. A check gives the chain from the permission
 *   to its patterns (`parent`) as contextual tuples, so `granted from parent` matches the
 *   patterns (SPEC 11.1).
 * - Rules that read the resource use the relations `granted_r` and `denied_r`. A plan cannot
 *   give the resource attributes to OpenFGA, so the plan uses the rules that do not read the
 *   resource, and `linked_r` (with no condition) to find the others.
 */
export function openFgaModel(policy: Policy): OpenFgaModel {
  const conditions: Record<string, FgaCondition> = {}
  // `user:*` with no condition keeps an entry point when the policy has no rules.
  const active: RelationReference[] = [{ type: 'user', wildcard: {} }]
  const tuples: TupleKey[] = []
  const perm = (pattern: string) => `permission:${objectId(pattern)}`
  for (const [role, { permissions }] of Object.entries(policy.roles))
    for (const p of permissions)
      tuples.push({ user: `role:${objectId(role)}#assignee`, relation: 'granted', object: perm(p) })
  policy.rules.forEach((rule, i) => {
    const name = `bd_rule_${i}`
    conditions[name] = {
      name,
      expression: celCondition(rule.when, refCel),
      parameters: { principal: MAP_ANY, resource: MAP_ANY, context: MAP_ANY },
    }
    active.push({ type: 'user', wildcard: {}, condition: name })
    tuples.push({ user: 'user:*', relation: 'active', object: `rule:${i}`, condition: { name } })
    tuples.push({ user: 'user:*', relation: 'linked', object: `rule:${i}` })
    const relation =
      (rule.effect === 'deny' ? 'denied' : 'granted') + (readsResource(rule.when) ? '_r' : '')
    for (const p of rule.permissions) {
      tuples.push({ user: `rule:${i}#active`, relation, object: perm(p) })
      if (relation.endsWith('_r'))
        tuples.push({ user: `rule:${i}#linked`, relation: `${relation}_any`, object: perm(p) })
    }
  })
  const self = { this: {} }
  const fromParent = (relation: string) => ({
    tupleToUserset: { tupleset: { relation: 'parent' }, computedUserset: { relation } },
  })
  const inherited = (relation: string): Userset => ({
    union: { child: [self, fromParent(relation)] },
  })
  const either = (a: string, b: string): Userset => ({
    union: { child: [{ computedUserset: { relation: a } }, { computedUserset: { relation: b } }] },
  })
  const model: WriteAuthorizationModelRequest = {
    schema_version: '1.1',
    type_definitions: [
      { type: 'user' },
      {
        type: 'role',
        relations: { assignee: self },
        metadata: { relations: { assignee: { directly_related_user_types: [{ type: 'user' }] } } },
      },
      {
        type: 'rule',
        relations: { active: self, linked: self },
        metadata: {
          relations: {
            active: { directly_related_user_types: active },
            linked: { directly_related_user_types: [{ type: 'user', wildcard: {} }] },
          },
        },
      },
      {
        type: 'permission',
        relations: {
          ...Object.fromEntries(
            [
              'parent',
              'granted',
              'denied',
              'granted_r',
              'denied_r',
              'granted_r_any',
              'denied_r_any',
            ].map(r => [r, r === 'parent' ? self : inherited(r)]),
          ),
          // A check gives the resource, so it uses all the rules.
          check_granted: either('granted', 'granted_r'),
          check_denied: either('denied', 'denied_r'),
        },
        metadata: {
          relations: {
            parent: { directly_related_user_types: [{ type: 'permission' }] },
            granted: {
              directly_related_user_types: [
                { type: 'user' },
                { type: 'role', relation: 'assignee' },
                { type: 'rule', relation: 'active' },
              ],
            },
            denied: { directly_related_user_types: [{ type: 'rule', relation: 'active' }] },
            granted_r: { directly_related_user_types: [{ type: 'rule', relation: 'active' }] },
            denied_r: { directly_related_user_types: [{ type: 'rule', relation: 'active' }] },
            granted_r_any: { directly_related_user_types: [{ type: 'rule', relation: 'linked' }] },
            denied_r_any: { directly_related_user_types: [{ type: 'rule', relation: 'linked' }] },
          },
        },
      },
    ],
    conditions,
  }
  return { model, tuples }
}
