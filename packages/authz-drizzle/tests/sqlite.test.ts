import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { afterAll, beforeAll } from 'vitest'

import { AUTHZ_TABLES_SQL, sqliteAuthzStore } from '../src/index.js'
import { TABLES, drizzleStoreContract } from './contract.js'

const client = createClient({
  url: `file:${join(mkdtempSync(join(tmpdir(), 'benchdog-authz-drizzle-')), 'test.db')}`,
})
const db = drizzle(client)

beforeAll(async () => {
  for (const sql of AUTHZ_TABLES_SQL.sqlite) await client.execute(sql)
})
afterAll(() => client.close())

drizzleStoreContract('SQLite, libSQL', async () => {
  for (const table of TABLES) await client.execute(`DELETE FROM ${table}`)
  return sqliteAuthzStore(db)
})
