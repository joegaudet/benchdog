# @benchdog-ts/identity-oidc

OIDC identity for `@benchdog-ts/authz`: it makes a `Principal` from a bearer token or from the
claims that your auth library already checked. It does not do a login flow and it does not make
tokens (ADR 0103).

```ts
import { bearerToken, oidcIdentity } from '@benchdog-ts/identity-oidc'

const identity = oidcIdentity({
  issuer: 'https://login.example.com/realms/acme',
  audience: 'api',
  claims: { rolesClaim: 'realm_access.roles', tenantClaim: 'org', groupsClaim: 'groups' },
})

const token = bearerToken(request.headers.get('authorization'))
const principal = token ? await identity.principalFrom({ token }) : null // null: answer 401
```

- The token check uses `jose`: the signature (the JWKS from the discovery document, or
  `jwksUri`), `iss`, `aud`, `exp` and `nbf`. A token that does not pass gives `null`.
- `principalFrom({ claims })` maps claims that a host library (Auth.js, Passport,
  `express-openid-connect`) already checked.
- The claim mapper (SPEC section 11.8): `id` from `sub`; `roles`, `tenant` and `groups` from the
  dot paths in `claims`; `email`, `amr`, `acr` and `aal` as attributes when the token has them.
- Machine clients (decision 18): a token with `gty: client-credentials` or `idtyp: app` gives
  `kind: 'service'`, and its scopes (`invoice:read`) become permissions (`invoice.read`).

The IdP packages (`identity-auth0`, `identity-clerk`, `identity-workos`, `identity-supabase`,
`identity-firebase`) use this package with their own claim mappers.
