# Identity

An identity adapter makes a principal from a token, or from the user of your auth library. It
checks the token with the JWKS of the issuer (`jose`). Benchdog does not do the login.

| IdP      | Package                          | Tenant from           | Roles from                     |
| -------- | -------------------------------- | --------------------- | ------------------------------ |
| Any OIDC | `@benchdog-ts/identity-oidc`     | a claim you set       | a claim you set                |
| Auth0    | `@benchdog-ts/identity-auth0`    | `org_id`              | a namespaced claim (an Action) |
| Clerk    | `@benchdog-ts/identity-clerk`    | `org_id` (or `o.id`)  | `org_role` (or `o.rol`)        |
| WorkOS   | `@benchdog-ts/identity-workos`   | `org_id`              | `role` and `roles`             |
| Supabase | `@benchdog-ts/identity-supabase` | `app_metadata.tenant` | `app_metadata.roles`           |
| Firebase | `@benchdog-ts/identity-firebase` | `firebase.tenant`     | the `roles` custom claim       |

```ts
import { auth0Identity } from '@benchdog-ts/identity-auth0'

const identity = auth0Identity({ domain: 'acme.us.auth0.com', audience: 'https://api.acme.com' })
const principal = await identity.principalFrom({ token })
```

A client-credentials token (machine to machine) gives a principal of kind `service`, with its
scopes as permissions.

## Readers

Readers take the user of a host library: `fromAuthJsToken`, `fromPassportUser`,
`fromNextjsAuth0`, `fromExpressOpenidConnect`, `fromClerkAuth`, `fromAuthKit`,
`fromSupabaseSession` and `fromFirebaseIdToken`.

## Directory

The `@benchdog-ts/directory-*` packages (Auth0, Clerk, WorkOS, Supabase, Firebase) list, invite,
block and remove users, and set the IdP roles. Give one to the admin API as `directory`.
`directorySyncWebhook` of `@benchdog-ts/directory-workos` changes grants from WorkOS Directory
Sync events.

In Ruby and Python, the same adapters are in `benchdog-authz`: `Benchdog::Authz::Directory` and
`benchdog_authz.directory`, with the WorkOS webhook. Your host code calls them.
