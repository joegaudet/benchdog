import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { afterAll, beforeAll } from 'vitest'

import { AUTHZ_TABLES_SQL, pgAuthzStore } from '../../src/index.js'
import { TABLES, drizzleStoreContract, ownDatabase, requiredUrl } from '../contract.js'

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
})
afterAll(() => pool.end())

drizzleStoreContract('PostgreSQL, node-postgres', async () => {
  await pool.query(`TRUNCATE ${TABLES.join(', ')}`)
  return pgAuthzStore(drizzle(pool))
})
