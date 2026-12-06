import type { Principal } from '@benchdog-ts/authz'

export type Claims = Record<string, unknown>

/**
 * Reads a claim by a dot path (`realm_access.roles`). A claim name that has dots (for example
 * `https://benchdog.dev/roles`) is read first as one name.
 */
export function readPath(claims: Claims, path: string): unknown {
  if (Object.hasOwn(claims, path)) return claims[path]
  let value: unknown = claims
  for (const part of path.split('.')) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
    value = (value as Claims)[part]
  }
  return value
}

/** A list of strings, or an empty list. */
export const strings = (x: unknown): string[] =>
  Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []

/** `invoice:read` is the permission `invoice.read` (SPEC 11.8). */
export const colonToDot = (s: string): string => s.replaceAll(':', '.')

/** The scopes of a token (space-separated) that name a permission (`a:b`), as permissions. */
export const scopePermissions = (scope: unknown): string[] =>
  typeof scope === 'string'
    ? scope
        .split(/\s+/)
        .filter(s => s.includes(':'))
        .map(colonToDot)
    : []

const COMMON = ['email', 'groups', 'amr', 'acr', 'aal'] as const

/** The common attributes (email, groups, amr, acr, aal), each only when the token has it. */
export function commonAttributes(claims: Claims): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const name of COMMON) if (claims[name] !== undefined) out[name] = claims[name]
  return out
}

/** True for a client-credentials (M2M) token (SPEC 11.8, decision 18). */
export const isServiceToken = (claims: Claims): boolean =>
  claims.gty === 'client-credentials' || claims.idtyp === 'app'

/** Makes a principal. `tenant` is left out when it is not a string. */
export function principal(
  claims: Claims,
  parts: {
    kind?: Principal['kind']
    tenant?: unknown
    roles: string[]
    permissions: string[]
    attributes: Record<string, unknown>
  },
): Principal | null {
  if (typeof claims.sub !== 'string' || claims.sub === '') return null
  return {
    id: claims.sub,
    kind: parts.kind ?? (isServiceToken(claims) ? 'service' : 'user'),
    ...(typeof parts.tenant === 'string' ? { tenant: parts.tenant } : {}),
    roles: parts.roles,
    permissions: parts.permissions,
    attributes: parts.attributes,
  }
}

export interface OidcClaimConfig {
  /** The dot path of the roles claim, for example `realm_access.roles`. No default. */
  rolesClaim?: string
  /** The dot path of the tenant claim, for example `tid`. No default. */
  tenantClaim?: string
  /** The dot path of the groups claim. Default: `groups`. */
  groupsClaim?: string
}

/** The generic OIDC claim mapper (SPEC 11.8, `oidc` in the claims vectors). */
export function mapOidcClaims(claims: Claims, config: OidcClaimConfig = {}): Principal {
  const attributes = commonAttributes(claims)
  delete attributes.groups
  const groups = readPath(claims, config.groupsClaim ?? 'groups')
  if (groups !== undefined) attributes.groups = groups
  const service = isServiceToken(claims)
  const out = principal(claims, {
    tenant: config.tenantClaim ? readPath(claims, config.tenantClaim) : undefined,
    roles: config.rolesClaim ? strings(readPath(claims, config.rolesClaim)) : [],
    permissions: service ? scopePermissions(claims.scope ?? claims.scp) : [],
    attributes,
  })
  if (!out) throw new Error('OIDC: the token has no subject (sub).')
  return out
}
