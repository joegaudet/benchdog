import { storeContract } from '@benchdog-ts/store-tests'
import { Kysely, PostgresDialect, sql } from 'kysely'
import { Migrator } from 'kysely/migration'
import pg from 'pg'
import { afterAll, beforeAll } from 'vitest'

import { benchdogMigrations, KyselyStore } from '../../src/index.js'
import type { BenchdogTables } from '../../src/index.js'

const url = process.env.BENCHDOG_TEST_POSTGRES_URL
if (!url) throw new Error('Set BENCHDOG_TEST_POSTGRES_URL to run the PostgreSQL tests.')
// Optional: the same database through PgBouncer in transaction mode, as Neon pools it.
const pooledUrl = process.env.BENCHDOG_TEST_POSTGRES_POOLED_URL

// A schema of its own: the Prisma tests push the same tables into this database.
const SCHEMA = 'benchdog_kysely'
const open = (connectionString: string) =>
  new Kysely<BenchdogTables>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, max: 8 }) }),
  })
const direct = open(url)
const pooled = pooledUrl ? open(pooledUrl) : undefined

beforeAll(async () => {
  await sql`create schema if not exists ${sql.id(SCHEMA)}`.execute(direct)
  // The Migrator takes a session lock, so it runs on the direct connection only.
  const { error } = await new Migrator({
    db: direct.withSchema(SCHEMA),
    provider: { getMigrations: async () => benchdogMigrations },
    migrationTableSchema: SCHEMA,
  }).migrateToLatest()
  if (error) throw error
})
afterAll(async () => {
  await direct.destroy()
  await pooled?.destroy()
})

// A pool of 8 connections: the concurrent writes of the contract race for real here.
storeContract('KyselyStore (PostgreSQL)', () => new KyselyStore(direct.withSchema(SCHEMA)))

if (pooled) {
  storeContract(
    'KyselyStore (PostgreSQL through PgBouncer, transaction mode)',
    () => new KyselyStore(pooled.withSchema(SCHEMA)),
  )
}
