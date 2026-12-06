import { celCondition } from '@benchdog-ts/authz'
import type { Condition } from '@benchdog-ts/authz'

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * The attribute names that the adapter adds. A host attribute must not use them. On the
 * resource: `bd_tenant` and `bd_has_id`. On the principal: `bd_tenant`, `bd_permissions`,
 * `bd_permission` (the permission of the check) and `bd_context` (the context of the check).
 */
export const RESERVED = ['bd_tenant', 'bd_has_id', 'bd_permissions', 'bd_permission', 'bd_context']

const orNull = (parent: string, key: string) => {
  if (!IDENT.test(key))
    throw new Error(`Cerbos: the attribute name "${key}" must be a CEL identifier.`)
  return `(has(${parent}.${key}) ? ${parent}.${key} : null)`
}

/** A reference of SPEC 11.3 as CEL. A missing value is null (SPEC 11.3). */
export function refCel(path: string): string {
  const [root, ...rest] = path.split('.')
  const key = rest[rest.length - 1] ?? ''
  const attr = root === 'principal' ? 'P.attr' : 'R.attr'
  if (root === 'context' && rest.length === 1) return orNull('P.attr.bd_context', key)
  if (root === 'principal' || root === 'resource') {
    if (rest.length === 1 && key === 'id')
      return root === 'principal' ? 'P.id' : '(R.attr.bd_has_id == true ? R.id : null)'
    if (rest.length === 1 && key === 'tenant') return orNull(attr, 'bd_tenant')
    if (rest.length === 2 && rest[0] === 'attributes') return orNull(attr, key)
  }
  throw new Error(`Authz: "${path}" is not a reference of SPEC 11.3.`)
}

/** A condition of SPEC 11.3 as a CEL expression for Cerbos (see `celCondition`). */
export const conditionCel = (c: Condition): string => celCondition(c, refCel)
