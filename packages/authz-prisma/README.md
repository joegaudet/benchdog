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

## Lists: only what the principal can see

`planToPrismaWhere(plan, fields)` turns the plan of `authz.scope()` into a Prisma `where`
(decision 14). `fields` names the model field of each reference.

```ts
const plan = await authz.scope(principal, 'read', 'invoice')
const where = planToPrismaWhere(plan, {
  'resource.id': 'id',
  'resource.tenant': 'orgId',
  'resource.attributes.ownerId': 'ownerId',
})
const invoices = await prisma.invoice.findMany({ where: where as Prisma.InvoiceWhereInput })
```

A missing value is null (SPEC section 11.3), so `ne` and `not` also match the rows with NULL.
The comparisons need numeric columns. A plan that compares two columns, or a reference with no
field, throws `UnsupportedPlanError`: then check each record with `authz.can`. On MySQL, the
default collation compares strings with no case; use a binary collation for exact matches.
