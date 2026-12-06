import type { IdentityAdapter, Principal } from '@benchdog-ts/authz'
import {
  colonToDot,
  commonAttributes,
  oidcIdentity,
  principal,
  strings,
} from '@benchdog-ts/identity-oidc'
import type { Claims, TokenOrClaims } from '@benchdog-ts/identity-oidc'

/** The WorkOS AuthKit access token mapper (SPEC 11.8, `workos` in the claims vectors). */
export function mapWorkosClaims(claims: Claims): Principal {
  const roles = Array.isArray(claims.roles)
    ? strings(claims.roles)
    : typeof claims.role === 'string'
      ? [claims.role]
      : []
  const out = principal(claims, {
    tenant: claims.org_id,
    roles,
    permissions: strings(claims.permissions).map(colonToDot),
    attributes: commonAttributes(claims),
  })
  if (!out) throw new Error('WorkOS: the token has no subject (sub).')
  return out
}

export interface WorkosIdentityOptions {
  /** The WorkOS client id (`client_...`). */
  clientId: string
}

const settings = (options: WorkosIdentityOptions) => ({
  issuer: `https://api.workos.com/user_management/${options.clientId}`,
  jwksUri: `https://api.workos.com/sso/jwks/${options.clientId}`,
})

/** An identity adapter for WorkOS AuthKit access tokens, with the WorkOS mapper. */
export const workosIdentity = Object.assign(
  (options: WorkosIdentityOptions): IdentityAdapter<TokenOrClaims> =>
    oidcIdentity({ ...settings(options), map: mapWorkosClaims }),
  { settings },
)

/** `@workos-inc/authkit-*`: the session of `withAuth()` or `getSession()`. */
export function fromAuthKit(
  session: { user?: unknown; accessToken?: string } | null | undefined,
): TokenOrClaims {
  return session?.user && session.accessToken ? { token: session.accessToken } : null
}
