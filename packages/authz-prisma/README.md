# @benchdog-ts/authz-prisma

The Prisma store for `@benchdog-ts/authz`: the grants, the dashboard roles and the authz audit
chain (SPEC section 11.10), on PostgreSQL, MySQL or SQLite.

1. Copy `prisma/benchdog-authz.prisma` (or `benchdog-authz.mysql.prisma`) into your Prisma schema
   folder, and run a migration.
2. Make the store with your generated client:

```ts
import { createAuthz } from '@benchdog-ts/authz'
import { PrismaAuthzStore } from '@benchdog-ts/authz-prisma'

const grants = new PrismaAuthzStore(prisma)
const authz = createAuthz({ engine, grants })

await grants.grant(
  { subject: 'auth0|65f0', role: 'auditor', tenant: 'org_acme' },
  {
    actor: { id: 'user:42', name: 'Joe' },
    source: 'dashboard',
    reason: 'Quarter-end audit',
  },
)
```

Each change is one transaction: it appends the next audit entry and makes the change. The
primary key of the audit table stops two writers from taking the same entry; the loser tries
again. The audit chain uses the hash rules of SPEC section 8.
