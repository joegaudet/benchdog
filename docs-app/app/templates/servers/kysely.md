# Kysely

The Kysely store keeps the flags, the segments and the audit log in PostgreSQL. It runs on Neon,
Supabase or any Postgres. It uses the tables of the [Prisma store](/servers/prisma.md), so one
database serves both stores.

## Setup

1. Install the store and Kysely: `pnpm add @benchdog-ts/kysely kysely pg`.
2. Run the migrations `benchdogMigrations` once.
3. Give your Kysely database to the store.

```ts
import { benchdogMigrations, KyselyStore } from '@benchdog-ts/kysely'
import { Kysely, PostgresDialect } from 'kysely'
import { Migrator } from 'kysely/migration'
import pg from 'pg'

const db = new Kysely({
  dialect: new PostgresDialect({
    pool: new pg.Pool({ connectionString: process.env.DATABASE_URL }),
  }),
})

const store = new KyselyStore(db)
```

You can also add `benchdogMigrations` to the migrations of your app.

## Neon and other poolers

Neon pools connections with PgBouncer in transaction mode (the host with `-pooler`). Supabase
does the same with Supavisor on port 6543. The store keeps no session state outside a
transaction: no `SET`, no `LISTEN` and no session lock. For this reason, the store runs through these
poolers.

The Kysely `Migrator` takes a session lock. Run it on a direct connection:

```ts
const direct = new Kysely({
  dialect: new PostgresDialect({
    pool: new pg.Pool({ connectionString: process.env.DATABASE_URL_UNPOOLED }),
  }),
})
const { error } = await new Migrator({
  db: direct,
  provider: { getMigrations: async () => benchdogMigrations },
}).migrateToLatest()
if (error) throw error
await direct.destroy()
```

On Neon, the direct URL is the host without `-pooler`.

## Writes

Each write is one transaction: the change and its audit entry. The key `(environment, seq)`
stops two writers from taking the same entry. The writer that loses tries again (`maxRetries`,
default 20).

## Tests

Kysely has a dialect for PGlite, a Postgres in the test process. Use it to run the store in tests
with no server:

```ts
import { PGlite } from '@electric-sql/pglite'
import { Kysely, PGliteDialect } from 'kysely'

const db = new Kysely({ dialect: new PGliteDialect({ pglite: new PGlite() }) })
```
