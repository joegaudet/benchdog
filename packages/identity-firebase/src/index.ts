import type { IdentityAdapter, Principal } from '@benchdog-ts/authz'
import { commonAttributes, oidcIdentity, principal, strings } from '@benchdog-ts/identity-oidc'
import type { Claims, TokenOrClaims } from '@benchdog-ts/identity-oidc'

/**
 * The Firebase ID token mapper (SPEC 11.8, `firebase` in the claims vectors). Custom claims are
 * top-level. The tenant is the Identity Platform tenant (`firebase.tenant`).
 */
export function mapFirebaseClaims(claims: Claims): Principal {
  const firebase = (
    typeof claims.firebase === 'object' && claims.firebase !== null ? claims.firebase : {}
  ) as Claims
  const attributes = commonAttributes(claims)
  if (typeof firebase.sign_in_provider === 'string') attributes.amr = [firebase.sign_in_provider]
  const out = principal(claims, {
    tenant: firebase.tenant,
    roles: strings(claims.roles),
    permissions: [],
    attributes,
  })
  if (!out) throw new Error('Firebase: the token has no subject (sub).')
  return out
}

export interface FirebaseIdentityOptions {
  projectId: string
}

const settings = (options: FirebaseIdentityOptions) => ({
  issuer: `https://securetoken.google.com/${options.projectId}`,
  audience: options.projectId,
  jwksUri:
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
})

/** An identity adapter for Firebase ID tokens, with the Firebase mapper. */
export const firebaseIdentity = Object.assign(
  (options: FirebaseIdentityOptions): IdentityAdapter<TokenOrClaims> =>
    oidcIdentity({ ...settings(options), map: mapFirebaseClaims }),
  { settings },
)

/** `firebase-admin`: the token of `auth().verifyIdToken()`. Firebase checked it. */
export const fromFirebaseIdToken = (decoded: Claims | null | undefined): TokenOrClaims =>
  decoded ? { claims: decoded } : null
