# @benchdog-ts/authz-drizzle

The Drizzle store for `@benchdog-ts/authz`: the grants, the dashboard roles and the authz audit
chain (SPEC section 11.10), on PostgreSQL, MySQL or SQLite.

```ts
import { drizzle } from 'drizzle-orm/node-postgres'
import { pgAuthzStore } from '@benchdog-ts/authz-drizzle'

const grants = pgAuthzStore(drizzle(pool))
```

- Tables: add `pgAuthzGrants`, `pgAuthzRoles` and `pgAuthzAudit` (or the `mysql*` or `sqlite*`
  tables) to your Drizzle schema, so that drizzle-kit makes the migration. `AUTHZ_TABLES_SQL`
  has the SQL when you do not use drizzle-kit.
- Stores: `pgAuthzStore(db)`, `mysqlAuthzStore(db)` and `sqliteAuthzStore(db)`.
- SQLite: use an async driver (libSQL, Turso, D1). better-sqlite3 runs transactions with no
  `await`, so it does not fit.
- `drizzle-orm` is a peer dependency.

## Lists: only what the principal can see

`planToDrizzleWhere(plan, columns)` turns the plan of `authz.scope()` into a Drizzle `where`.

```ts
const where = planToDrizzleWhere(await authz.scope(principal, 'read', 'invoice'), {
  'resource.id': invoices.id,
  'resource.attributes.ownerId': invoices.ownerId,
})
const rows = await db.select().from(invoices).where(where)
```

The null rules and the limits are the same as for `planToPrismaWhere`.
