# @benchdog-ts/identity-clerk

Clerk identity for `@benchdog-ts/authz`, on `@benchdog-ts/identity-oidc`.

```ts
import { auth } from '@clerk/nextjs/server'
import { clerkIdentity, fromClerkAuth } from '@benchdog-ts/identity-clerk'

const identity = clerkIdentity({ issuer: 'https://clerk.example.com' })
const principal = await identity.principalFrom(fromClerkAuth(await auth()))
```

- Session token version 2: `tenant` from `o.id`, `roles` from `o.rol`. The permissions in
  `o.per` need the `fpm` map, so the mapper does not read them.
- Version 1: `tenant` from `org_id`, `roles` from `org_role` (with no `org:` prefix),
  `permissions` from `org_permissions` (`org:invoice:read` becomes `invoice.read`).
- `fromClerkAuth(auth())` uses the claims that Clerk already checked. A bearer token goes
  through `principalFrom({ token })`.
