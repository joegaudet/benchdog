import type { IdentityAdapter, Principal } from '@benchdog-ts/authz'
import {
  colonToDot,
  commonAttributes,
  isServiceToken,
  oidcIdentity,
  principal,
  readPath,
  scopePermissions,
  strings,
} from '@benchdog-ts/identity-oidc'
import type { Claims, TokenOrClaims } from '@benchdog-ts/identity-oidc'

export interface Auth0ClaimConfig {
  /**
   * The claim with the roles. Auth0 adds roles to a token only with an Action, in a namespaced
   * claim. Default: `https://benchdog.dev/roles`.
   */
  rolesClaim?: string
}

/** The Auth0 claim mapper (SPEC 11.8, `auth0` in the claims vectors). */
export function mapAuth0Claims(claims: Claims, config: Auth0ClaimConfig = {}): Principal {
  const service = isServiceToken(claims)
  const out = principal(claims, {
    tenant: claims.org_id,
    roles: service
      ? []
      : strings(readPath(claims, config.rolesClaim ?? 'https://benchdog.dev/roles')),
    permissions: service
      ? scopePermissions(claims.scope)
      : strings(claims.permissions).map(colonToDot),
    attributes: commonAttributes(claims),
  })
  if (!out) throw new Error('Auth0: the token has no subject (sub).')
  return out
}

export interface Auth0IdentityOptions extends Auth0ClaimConfig {
  /** The Auth0 domain, for example `example.us.auth0.com` (or a custom domain). */
  domain: string
  /** The API identifier (the `aud` of the access token). */
  audience: string | string[]
}

/** An identity adapter for Auth0 access tokens, with the Auth0 claim mapper. */
export function auth0Identity(options: Auth0IdentityOptions): IdentityAdapter<TokenOrClaims> {
  return oidcIdentity({
    issuer: `https://${options.domain.replace(/^https:\/\//, '').replace(/\/$/, '')}/`,
    audience: options.audience,
    map: claims => mapAuth0Claims(claims, options),
  })
}

/** `@auth0/nextjs-auth0`: the session of `auth0.getSession()`. */
export function fromNextjsAuth0(
  session: { user?: Claims; tokenSet?: { accessToken?: string } } | null | undefined,
): TokenOrClaims {
  if (session?.tokenSet?.accessToken) return { token: session.tokenSet.accessToken }
  return session?.user ? { claims: session.user } : null
}

/** `express-openid-connect`: `req.oidc`. The access token has the roles and permissions. */
export function fromExpressOpenidConnect(req: {
  oidc?: { accessToken?: { access_token?: string }; idTokenClaims?: Claims }
}): TokenOrClaims {
  if (req.oidc?.accessToken?.access_token) return { token: req.oidc.accessToken.access_token }
  return req.oidc?.idTokenClaims ? { claims: req.oidc.idTokenClaims } : null
}
