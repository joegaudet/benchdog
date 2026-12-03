import { drizzle } from 'drizzle-orm/mysql2'
import mysql from 'mysql2/promise'
import { afterAll, beforeAll } from 'vitest'

import { AUTHZ_TABLES_SQL, mysqlAuthzStore } from '../../src/index.js'
import { TABLES, drizzleStoreContract, ownDatabase, requiredUrl } from '../contract.js'

const base = requiredUrl('BENCHDOG_TEST_MYSQL_URL')
const own = ownDatabase(base)
let pool: mysql.Pool

beforeAll(async () => {
  const admin = await mysql.createConnection(base)
  await admin.query(`CREATE DATABASE IF NOT EXISTS ${own.name}`)
  await admin.end()
  pool = mysql.createPool(own.url)
  for (const sql of AUTHZ_TABLES_SQL.mysql) await pool.query(sql)
})
afterAll(() => pool.end())

drizzleStoreContract('MySQL, mysql2', async () => {
  for (const table of TABLES) await pool.query(`DELETE FROM ${table}`)
  return mysqlAuthzStore(drizzle({ client: pool }))
})
