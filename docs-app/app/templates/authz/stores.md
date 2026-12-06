# Stores and filters

## Grant stores

A grant store keeps the grants, the store roles and the authz audit chain (SPEC 11.10). Each
store passes `authzStoreContract`.

- `MemoryGrantStore` (all three languages): for tests and small apps.
- `@benchdog-ts/authz-prisma`: `PrismaAuthzStore`. Add the models of
  `prisma/benchdog-authz.prisma` to your schema.
- `@benchdog-ts/authz-drizzle`: `pgAuthzStore`, `mysqlAuthzStore` and `sqliteAuthzStore`.

## Filters

`authz.scope(principal, action, kind)` gives a query plan. A filter adapter turns it into a
`where`. `fields` names the column of each reference.

```ts
import { planToPrismaWhere } from '@benchdog-ts/authz-prisma'

const plan = await authz.scope(principal, 'read', 'invoice')
const where = planToPrismaWhere(plan, {
  'resource.id': 'id',
  'resource.attributes.ownerId': 'ownerId',
})
const invoices = await prisma.invoice.findMany({ where })
```

- Drizzle: `planToDrizzleWhere(plan, columns)`.
- Rails: `Benchdog::Rails::Authz.where(relation, plan, fields)` (Arel).
- Django: `q_filter(plan, fields)` (a `Q`).
- Your own SQL builder: `buildFilter(plan, fields, builder)`.

Each filter keeps the null rules of SPEC 11.3: a comparison with a missing value is false, so
`ne` and `notIn` do not match a `NULL` column. Each filter adapter passes `filterContract`.
