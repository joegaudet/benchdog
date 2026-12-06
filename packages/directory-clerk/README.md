# @benchdog-ts/directory-clerk

The Clerk Backend API as a directory for the Authz admin API (`@benchdog-ts/admin-api/authz`).

```ts
import { clerkDirectory } from '@benchdog-ts/directory-clerk'

const directory = clerkDirectory({ secretKey: process.env.CLERK_SECRET_KEY! })
const authz = authzAdmin({ store, policy, directory })
```

- `invite` with a `tenant` makes an organization invitation. With no `tenant`, it makes an
  instance invitation.
- `block` and `unblock` ban and unban the user.
- Clerk roles are organization roles, so `setIdpRoles` needs a tenant (the organization id) and
  one role. The adapter adds the `org:` prefix; the claim mapper of
  `@benchdog-ts/identity-clerk` takes it away.
