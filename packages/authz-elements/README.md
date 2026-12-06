# @benchdog-ts/authz-elements

Embeddable Benchdog Authz components for the admin area of your app (decision 12): a member list
and a role picker. They read and write the Authz admin routes (`/authz/users`, `/authz/grants`,
`/authz/roles`) of your Benchdog admin API, which checks the permissions of the signed-in admin.

```tsx
import { ElementsClient } from '@benchdog-ts/authz-elements'
import { MemberList } from '@benchdog-ts/authz-elements/react'

const client = new ElementsClient({ base: '/benchdog/api' })
<MemberList client={client} tenant={org.id} reason="Changed in the team settings" />
```

For Ember, use `<MemberList @client={{client}} @tenant={{org.id}} @reason="…" />` from
`@benchdog-ts/ember/authz`.

- `members(tenant)`: the users with an allow grant of a role in the tenant.
- `setRole(subject, tenant, role | null, reason)`: one role for each member in a tenant. Each
  change goes to the authz audit log with the reason.
