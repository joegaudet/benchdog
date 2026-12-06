# @benchdog-ts/identity-workos

WorkOS AuthKit identity for `@benchdog-ts/authz`, on `@benchdog-ts/identity-oidc`.

```ts
import { fromAuthKit, workosIdentity } from '@benchdog-ts/identity-workos'

const identity = workosIdentity({ clientId: 'client_123' })
const principal = await identity.principalFrom(fromAuthKit(await withAuth()))
```

- The issuer is `https://api.workos.com/user_management/<clientId>`, and the JWKS is
  `https://api.workos.com/sso/jwks/<clientId>`.
- `tenant` from `org_id`, `roles` from `roles` (or `[role]`), `permissions` from `permissions`
  (`invoice:read` becomes `invoice.read`).
