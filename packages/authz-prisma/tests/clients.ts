// Prisma clients for the tests, one for each database. Each client comes from the shipped
// schema files (scripts/generate-test-clients.mjs).
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'
import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { PrismaPg } from '@prisma/adapter-pg'

import { PrismaClient as MysqlClient } from './.generated/mysql/client/client.js'
import { PrismaClient as PostgresClient } from './.generated/postgresql/client/client.js'
import { PrismaClient as SqliteClient } from './.generated/sqlite/client/client.js'

export type Provider = 'postgresql' | 'mysql' | 'sqlite'

/** Creates the Benchdog Authz tables with `prisma db push`. */
export function pushSchema(provider: Provider, url: string): void {
  const schema = fileURLToPath(new URL(`./.generated/${provider}/schema`, import.meta.url))
  execFileSync('pnpm', ['exec', 'prisma', 'db', 'push', '--schema', schema, '--url', url], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
}

export function clientFor(provider: Provider, url: string) {
  switch (provider) {
    case 'sqlite':
      return new SqliteClient({ adapter: new PrismaBetterSqlite3({ url }) })
    case 'postgresql':
      return new PostgresClient({ adapter: new PrismaPg({ connectionString: url }) })
    case 'mysql':
      return new MysqlClient({ adapter: new PrismaMariaDb(url) })
  }
}

/** The URL from an environment variable. These tests need a database, so a missing URL fails. */
export function requiredUrl(name: string): string {
  const url = process.env[name]
  if (!url) throw new Error(`Set ${name} to run these tests (CONTRIBUTING.md, "Databases").`)
  return url
}

/**
 * The same server with the database `<name>_authz`. `prisma db push` makes it. The flag store
 * tests (packages/prisma) push their own schema to `<name>` at the same time, and a push drops
 * the tables that its schema does not have.
 */
export function ownDatabase(url: string): string {
  const u = new URL(url)
  u.pathname = `${u.pathname.replace(/\/$/, '')}_authz`
  return u.toString()
}
