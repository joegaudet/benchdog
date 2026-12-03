# @benchdog-ts/directory-firebase

Firebase Authentication (with `firebase-admin`) as a directory for the Authz admin API
(`@benchdog-ts/admin-api/authz`).

```ts
import { getAuth } from 'firebase-admin/auth'
import { firebaseDirectory } from '@benchdog-ts/directory-firebase'

const directory = firebaseDirectory({
  auth: getAuth(),
  sendInvite: async (email, link) => mailer.send(email, link),
})
const authz = authzAdmin({ store, policy, directory })
```

- The adapter takes the `Auth` object of `firebase-admin`. It does not import `firebase-admin`,
  so the package has no new runtime dependency.
- `invite` makes the user and a password reset link. Give `sendInvite` to send the link.
- `block` and `unblock` set `disabled`. `setIdpRoles` sets the `roles` custom claim (and
  `tenant` when given). The claim mapper of `@benchdog-ts/identity-firebase` reads them.
- For Identity Platform tenants, give `authForTenant`.
