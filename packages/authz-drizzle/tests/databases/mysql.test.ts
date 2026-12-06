import { drizzle } from 'drizzle-orm/mysql2'
import { boolean, double, mysqlTable, varchar } from 'drizzle-orm/mysql-core'
import mysql from 'mysql2/promise'
import { afterAll, beforeAll } from 'vitest'

import { AUTHZ_TABLES_SQL, mysqlAuthzStore } from '../../src/index.js'
import { TABLES, drizzleStoreContract, ownDatabase, requiredUrl } from '../contract.js'
import { RESOURCES_SQL, drizzleFilterContract } from '../resources.js'

const base = requiredUrl('BENCHDOG_TEST_MYSQL_URL')
const own = ownDatabase(base)
let pool: mysql.Pool

beforeAll(async () => {
  const admin = await mysql.createConnection(base)
  await admin.query(`CREATE DATABASE IF NOT EXISTS ${own.name}`)
  await admin.end()
  pool = mysql.createPool(own.url)
  for (const sql of AUTHZ_TABLES_SQL.mysql) await pool.query(sql)
  await pool.query(RESOURCES_SQL({ text: 'varchar(191)', number: 'double', boolean: 'boolean' }))
})
afterAll(() => pool.end())

drizzleStoreContract('MySQL, mysql2', async () => {
  for (const table of TABLES) await pool.query(`DELETE FROM ${table}`)
  return mysqlAuthzStore(drizzle({ client: pool }))
})

const resources = mysqlTable('benchdog_test_resources', {
  id: varchar('id', { length: 64 }).primaryKey(),
  tenant: varchar('tenant', { length: 191 }),
  ownerId: varchar('owner_id', { length: 191 }),
  amount: double('amount'),
  team: varchar('team', { length: 191 }),
  archived: boolean('archived'),
  visibility: varchar('visibility', { length: 191 }),
})

drizzleFilterContract('MySQL, mysql2', resources, async (where, rows) => {
  const db = drizzle({ client: pool })
  await db.delete(resources)
  if (rows.length) await db.insert(resources).values(rows)
  return (await db.select({ id: resources.id }).from(resources).where(where)).map(r => r.id)
})
