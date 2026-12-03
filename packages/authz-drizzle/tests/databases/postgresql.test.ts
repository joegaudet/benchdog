import { drizzle } from 'drizzle-orm/node-postgres'
import { boolean, doublePrecision, pgTable, text } from 'drizzle-orm/pg-core'
import pg from 'pg'
import { afterAll, beforeAll } from 'vitest'

import { AUTHZ_TABLES_SQL, pgAuthzStore } from '../../src/index.js'
import { TABLES, drizzleStoreContract, ownDatabase, requiredUrl } from '../contract.js'
import { RESOURCES_SQL, drizzleFilterContract } from '../resources.js'

const base = requiredUrl('BENCHDOG_TEST_POSTGRES_URL')
const own = ownDatabase(base)
const pool = new pg.Pool({ connectionString: own.url })

beforeAll(async () => {
  const admin = new pg.Client({ connectionString: base })
  await admin.connect()
  const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [own.name])
  if (exists.rowCount === 0) await admin.query(`CREATE DATABASE ${own.name}`)
  await admin.end()
  for (const sql of AUTHZ_TABLES_SQL.pg) await pool.query(sql)
  await pool.query(RESOURCES_SQL({ text: 'text', number: 'double precision', boolean: 'boolean' }))
})
afterAll(() => pool.end())

drizzleStoreContract('PostgreSQL, node-postgres', async () => {
  await pool.query(`TRUNCATE ${TABLES.join(', ')}`)
  return pgAuthzStore(drizzle(pool))
})

const resources = pgTable('benchdog_test_resources', {
  id: text('id').primaryKey(),
  tenant: text('tenant'),
  ownerId: text('owner_id'),
  amount: doublePrecision('amount'),
  team: text('team'),
  archived: boolean('archived'),
  visibility: text('visibility'),
})

drizzleFilterContract('PostgreSQL, node-postgres', resources, async (where, rows) => {
  const db = drizzle(pool)
  await db.delete(resources)
  if (rows.length) await db.insert(resources).values(rows)
  return (await db.select({ id: resources.id }).from(resources).where(where)).map(r => r.id)
})
