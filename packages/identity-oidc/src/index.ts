import type { IdentityAdapter, Principal } from '@benchdog-ts/authz'
import { createRemoteJWKSet, errors, jwtVerify } from 'jose'
import type { JWTVerifyGetKey } from 'jose'

import { mapOidcClaims } from './claims.js'
import type { Claims, OidcClaimConfig } from './claims.js'

export {
  colonToDot,
  commonAttributes,
  isServiceToken,
  mapOidcClaims,
  principal,
  readPath,
  scopePermissions,
  strings,
} from './claims.js'
export type { Claims, OidcClaimConfig } from './claims.js'

/** The input of an identity adapter: a bearer token, or claims that a host library checked. */
export type TokenOrClaims = { token: string } | { claims: Claims } | null | undefined

export interface OidcIdentityOptions {
  /** The issuer (`iss`). The JWKS comes from its discovery document, unless `jwksUri` is set. */
  issuer: string
  /** The expected audience (`aud`). */
  audience?: string | string[]
  jwksUri?: string
  /** The accepted algorithms. Default: the algorithms of the keys. */
  algorithms?: string[]
  /** Seconds of clock skew. Default: 0. */
  clockTolerance?: number
  /** The claim config of the generic mapper. */
  claims?: OidcClaimConfig
  /** A claim mapper in place of the generic one (the IdP packages give one). */
  map?: (claims: Claims) => Principal | null
}

/**
 * An identity adapter for any OIDC issuer (ADR 0103). It checks a bearer token with `jose`: the
 * signature (JWKS, cached by `jose`), `iss`, `aud`, `exp` and `nbf`. A token that does not pass
 * gives `null`, and the host answers 401. It does not do a login flow.
 */
export function oidcIdentity(options: OidcIdentityOptions): IdentityAdapter<TokenOrClaims> {
  const map = options.map ?? ((c: Claims) => mapOidcClaims(c, options.claims))
  let keys: Promise<JWTVerifyGetKey> | undefined
  const jwks = () =>
    (keys ??= (async () => {
      let uri = options.jwksUri
      if (!uri) {
        const url = `${options.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`
        const response = await fetch(url)
        if (!response.ok) throw new Error(`OIDC: ${url} gave ${response.status}.`)
        uri = ((await response.json()) as { jwks_uri: string }).jwks_uri
      }
      return createRemoteJWKSet(new URL(uri))
    })().catch(error => {
      keys = undefined
      throw error
    }))

  const mapOrNull = (claims: Claims) =>
    typeof claims.sub === 'string' && claims.sub !== '' ? map(claims) : null

  return {
    async principalFrom(input) {
      if (!input) return null
      if ('claims' in input) return mapOrNull(input.claims)
      try {
        const { payload } = await jwtVerify(input.token, await jwks(), {
          issuer: options.issuer,
          ...(options.audience ? { audience: options.audience } : {}),
          ...(options.algorithms ? { algorithms: options.algorithms } : {}),
          ...(options.clockTolerance ? { clockTolerance: options.clockTolerance } : {}),
        })
        return mapOrNull(payload)
      } catch (error) {
        if (error instanceof errors.JOSEError) return null
        throw error
      }
    },
  }
}

/** Reads the bearer token from an `Authorization` header. */
export function bearerToken(header: string | null | undefined): string | undefined {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '')
  return match?.[1]
}

/**
 * Auth.js: the JWT of the `jwt` callback (`getToken()` on the server). Keep the profile claims
 * in the `jwt` callback, then give the token here.
 */
export const fromAuthJsToken = (token: Claims | null | undefined): TokenOrClaims =>
  token ? { claims: token } : null

/** Passport: `claimsOf` reads the claims that the strategy put on `req.user`. */
export function fromPassportUser<User>(
  req: { user?: User },
  claimsOf: (user: User) => Claims | undefined,
): TokenOrClaims {
  const claims = req.user === undefined ? undefined : claimsOf(req.user)
  return claims ? { claims } : null
}
