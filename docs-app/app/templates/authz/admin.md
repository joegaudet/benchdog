# Admin API and dashboard

`authzAdmin` of `@benchdog-ts/admin-api/authz` adds the Authz routes under `/authz`: roles,
grants, effective permissions, explain, the audit chain, approvals, and users.

```ts
import { createAdminApi } from '@benchdog-ts/admin-api'
import { authzAdmin } from '@benchdog-ts/admin-api/authz'

const api = createAdminApi({
  // ...the flag options...
  authz: authzAdmin({ store, policy, protected: true }),
})
```

- Each change needs a `reason`, and goes to the authz audit chain.
- With `protected: true`, a role or grant change waits for a second person
  (`POST /authz/approvals/{id}/approve`).
- With `directory`, the Users page lists the users of the IdP.

The dashboard shows the Access pages (Users, Roles, Grants, Explain) when the host has Authz.

## The dogfood shim

The admin API checks its own routes with Authz. `DASHBOARD_POLICY` has the four dashboard roles
as Authz roles, with the permissions of `DASHBOARD_PERMISSIONS`, and the tenant is the
environment. The `roleFor` hook of the host still works: the admin API makes a grant from it
(`dashboardGrants`), and joins it with the grants of the store. Deny wins.
