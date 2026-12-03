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
