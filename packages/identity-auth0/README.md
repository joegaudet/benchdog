# @benchdog-ts/identity-auth0

Auth0 identity for `@benchdog-ts/authz`, on `@benchdog-ts/identity-oidc`.

```ts
import { auth0Identity, fromExpressOpenidConnect } from '@benchdog-ts/identity-auth0'

const identity = auth0Identity({
  domain: 'example.us.auth0.com',
  audience: 'https://api.example.com',
})
const principal = await identity.principalFrom(fromExpressOpenidConnect(req))
```

- `id` from `sub`, `tenant` from `org_id` (Auth0 Organizations), `permissions` from
  `permissions` (RBAC for APIs; `invoice:read` becomes `invoice.read`).
- Roles: Auth0 adds roles only with an Action, in a namespaced claim. Set `rolesClaim` (default
  `https://benchdog.dev/roles`).
- A client-credentials token (`gty: client-credentials`, M2M) gives `kind: 'service'`, with the
  scopes as permissions.
- Readers: `fromNextjsAuth0(session)` (`@auth0/nextjs-auth0`) and `fromExpressOpenidConnect(req)`.
