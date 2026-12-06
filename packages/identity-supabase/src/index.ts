import type { IdentityAdapter, Principal } from '@benchdog-ts/authz'
import { commonAttributes, oidcIdentity, principal, strings } from '@benchdog-ts/identity-oidc'
import type { Claims, TokenOrClaims } from '@benchdog-ts/identity-oidc'

/**
 * The Supabase Auth mapper (SPEC 11.8, `supabase` in the claims vectors). Supabase has no
 * organizations. The tenant and the roles come from `app_metadata` (the user cannot change it).
 */
export function mapSupabaseClaims(claims: Claims): Principal {
  const app = (
    typeof claims.app_metadata === 'object' && claims.app_metadata !== null
      ? claims.app_metadata
      : {}
  ) as Claims
  const attributes = commonAttributes(claims)
  if (Array.isArray(claims.amr))
    attributes.amr = claims.amr.flatMap(a =>
      typeof a === 'object' && a !== null && typeof (a as Claims).method === 'string'
        ? [(a as Claims).method]
        : [],
    )
  const out = principal(claims, {
    tenant: app.tenant,
    roles: strings(app.roles),
    permissions: [],
    attributes,
  })
  if (!out) throw new Error('Supabase: the token has no subject (sub).')
  return out
}

export interface SupabaseIdentityOptions {
  /** The project URL, for example `https://abc.supabase.co`. */
  url: string
}

const settings = (options: SupabaseIdentityOptions) => {
  const issuer = `${options.url.replace(/\/$/, '')}/auth/v1`
  return { issuer, jwksUri: `${issuer}/.well-known/jwks.json`, audience: 'authenticated' }
}

/** An identity adapter for Supabase access tokens (asymmetric signing keys). */
export const supabaseIdentity = Object.assign(
  (options: SupabaseIdentityOptions): IdentityAdapter<TokenOrClaims> =>
    oidcIdentity({ ...settings(options), map: mapSupabaseClaims }),
  { settings },
)

/** `supabase.auth.getClaims()`: Supabase checked the token. */
export function fromSupabaseClaims(result: {
  data: { claims: Claims } | null
  error: unknown
}): TokenOrClaims {
  return result.data && !result.error ? { claims: result.data.claims } : null
}

/** A supabase-js session (`getSession()`): its access token. */
export const fromSupabaseSession = (
  session: { access_token: string } | null | undefined,
): TokenOrClaims => (session ? { token: session.access_token } : null)
