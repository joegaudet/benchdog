# @benchdog-ts/directory-workos

WorkOS User Management as a directory for the Authz admin API (`@benchdog-ts/admin-api/authz`),
and a route for WorkOS Directory Sync events.

```ts
import { WorkOS } from '@workos-inc/node'
import { directorySyncWebhook, workosDirectory } from '@benchdog-ts/directory-workos'

const directory = workosDirectory({ apiKey: process.env.WORKOS_API_KEY! })
const authz = authzAdmin({ store, policy, directory })

// POST /webhooks/workos
const webhook = directorySyncWebhook({
  workos: new WorkOS(process.env.WORKOS_API_KEY!),
  secret: process.env.WORKOS_WEBHOOK_SECRET!,
  store,
  groupRoles: { Finance: 'accountant', Auditors: 'viewer' },
})
```

- WorkOS has no user ban. `block` deactivates the organization memberships of the user, and
  `unblock` reactivates them.
- A membership has one role, so `setIdpRoles` needs a tenant (the organization id) and one role.
- The webhook checks the signature with `workos.webhooks.verifyHeader`. A request with a bad
  signature gets 401 and changes nothing. A user that joins a group in `groupRoles` gets the
  role in the organization of the directory. A user that leaves the group, or is deleted, loses
  it. Each change goes to the authz audit log, with the actor `scim:workos` and the source
  `external`.
- Benchdog does not run a SCIM server. `@workos-inc/node` is an optional peer dependency: only
  the webhook needs it.
