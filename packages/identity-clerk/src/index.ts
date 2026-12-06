import type { IdentityAdapter, Principal } from '@benchdog-ts/authz'
import {
  colonToDot,
  commonAttributes,
  oidcIdentity,
  principal,
  strings,
} from '@benchdog-ts/identity-oidc'
import type { Claims, TokenOrClaims } from '@benchdog-ts/identity-oidc'

const withoutOrg = (s: string) => s.replace(/^org:/, '')

/**
 * The Clerk session token mapper (SPEC 11.8, `clerk` in the claims vectors). Version 2 has the
 * organization in `o`. Its permissions (`o.per`) need the `fpm` map, so the mapper does not read
 * them. Version 1 has `org_id`, `org_role` and `org_permissions`.
 */
export function mapClerkClaims(claims: Claims): Principal {
  const attributes = commonAttributes(claims)
  let parts: { tenant: unknown; roles: string[]; permissions: string[] }
  if (claims.v === 2) {
    const o = (typeof claims.o === 'object' && claims.o !== null ? claims.o : {}) as Claims
    parts = { tenant: o.id, roles: typeof o.rol === 'string' ? [o.rol] : [], permissions: [] }
  } else {
    parts = {
      tenant: claims.org_id,
      roles: typeof claims.org_role === 'string' ? [withoutOrg(claims.org_role)] : [],
      permissions: strings(claims.org_permissions).map(p => colonToDot(withoutOrg(p))),
    }
  }
  const out = principal(claims, { ...parts, attributes })
  if (!out) throw new Error('Clerk: the token has no subject (sub).')
  return out
}

export interface ClerkIdentityOptions {
  /** The Frontend API URL of the Clerk instance (the `iss` of the session token). */
  issuer: string
}

/** An identity adapter for Clerk session tokens (bearer), with the Clerk mapper. */
export function clerkIdentity(options: ClerkIdentityOptions): IdentityAdapter<TokenOrClaims> {
  return oidcIdentity({ issuer: options.issuer, map: mapClerkClaims })
}

/** `@clerk/*`: the result of `auth()` (or `getAuth(req)`). Clerk checked the token. */
export function fromClerkAuth(
  auth: { userId?: string | null; sessionClaims?: Claims | null } | null | undefined,
): TokenOrClaims {
  return auth?.userId && auth.sessionClaims ? { claims: auth.sessionClaims } : null
}
