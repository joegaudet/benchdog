import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { afterAll, beforeAll } from 'vitest'

import { AUTHZ_TABLES_SQL, sqliteAuthzStore } from '../src/index.js'
import { TABLES, drizzleStoreContract } from './contract.js'
import { RESOURCES_SQL, drizzleFilterContract } from './resources.js'

const client = createClient({
  url: `file:${join(mkdtempSync(join(tmpdir(), 'benchdog-authz-drizzle-')), 'test.db')}`,
})
const db = drizzle(client)

beforeAll(async () => {
  for (const sql of AUTHZ_TABLES_SQL.sqlite) await client.execute(sql)
  await client.execute(RESOURCES_SQL({ text: 'text', number: 'real', boolean: 'integer' }))
})
afterAll(() => client.close())

drizzleStoreContract('SQLite, libSQL', async () => {
  for (const table of TABLES) await client.execute(`DELETE FROM ${table}`)
  return sqliteAuthzStore(db)
})

const resources = sqliteTable('benchdog_test_resources', {
  id: text('id').primaryKey(),
  tenant: text('tenant'),
  ownerId: text('owner_id'),
  amount: real('amount'),
  team: text('team'),
  archived: integer('archived', { mode: 'boolean' }),
  visibility: text('visibility'),
})

drizzleFilterContract('SQLite, libSQL', resources, async (where, rows) => {
  await db.delete(resources)
  if (rows.length) await db.insert(resources).values(rows)
  return (await db.select({ id: resources.id }).from(resources).where(where)).map(r => r.id)
})
