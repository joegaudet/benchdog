# @benchdog-ts/directory-auth0

The Auth0 Management API as a directory for the Authz admin API (`@benchdog-ts/admin-api/authz`).

```ts
import { authzAdmin } from '@benchdog-ts/admin-api/authz'
import { auth0Directory } from '@benchdog-ts/directory-auth0'

const directory = auth0Directory({
  domain: 'acme.us.auth0.com',
  clientId: process.env.AUTH0_M2M_CLIENT_ID!,
  clientSecret: process.env.AUTH0_M2M_CLIENT_SECRET!,
  connection: 'Username-Password-Authentication',
  sendInvite: async (email, link) => mailer.send(email, link),
})
const authz = authzAdmin({ store, policy, directory })
```

- The client must be a machine-to-machine application with access to the Management API
  (`read:users`, `create:users`, `update:users`, `delete:users`, `read:roles`,
  `create:role_members`, `delete:role_members`).
- `invite` makes the user in `connection` and a password change ticket. Give `sendInvite` to
  send the link of the ticket.
- `block` and `unblock` set `blocked`. `setIdpRoles` sets the Auth0 roles of the user (roles
  with the given names), in an Auth0 Organization when a tenant is given.
- Keep the client secret on the server. Do not give these routes to a browser bundle.
