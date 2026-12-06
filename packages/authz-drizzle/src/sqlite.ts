import { asc, desc, eq } from 'drizzle-orm'
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core'

import {
  sqliteAuthzAudit as audit,
  sqliteAuthzGrants as grants,
  sqliteAuthzRoles as roles,
} from './tables.js'
import { DrizzleAuthzStore } from './store.js'
import type { AuthzRows, DrizzleAuthzStoreOptions } from './store.js'

type AsyncSqlite<R, S extends Record<string, unknown>> = BaseSQLiteDatabase<'async', R, S>

const rowsOf = <R, S extends Record<string, unknown>>(db: AsyncSqlite<R, S>): AuthzRows => ({
  lastAudit: async () => (await db.select().from(audit).orderBy(desc(audit.seq)).limit(1))[0]?.data,
  insertAudit: async row => void (await db.insert(audit).values(row)),
  audit: async () => (await db.select().from(audit).orderBy(asc(audit.seq))).map(r => r.data),
  hasGrant: async id =>
    (await db.select({ id: grants.id }).from(grants).where(eq(grants.id, id))).length > 0,
  insertGrant: async row => void (await db.insert(grants).values(row)),
  deleteGrant: async id => void (await db.delete(grants).where(eq(grants.id, id))),
  grants: async subject =>
    (
      await (subject === undefined
        ? db.select().from(grants)
        : db.select().from(grants).where(eq(grants.subject, subject)))
    ).map(r => r.data),
  role: async name => (await db.select().from(roles).where(eq(roles.name, name)))[0]?.data,
  roles: async () => db.select().from(roles),
  putRole: async (name, data) =>
    void (await db
      .insert(roles)
      .values({ name, data })
      .onConflictDoUpdate({ target: roles.name, set: { data } })),
  deleteRole: async name => void (await db.delete(roles).where(eq(roles.name, name))),
})

/**
 * The authz store on an async Drizzle SQLite database (libSQL, Turso, D1). better-sqlite3 runs
 * transactions with no `await`, so it does not fit; use libSQL with a `file:` URL in its place.
 */
export function sqliteAuthzStore<R, S extends Record<string, unknown>>(
  db: AsyncSqlite<R, S>,
  options?: DrizzleAuthzStoreOptions,
): DrizzleAuthzStore {
  return new DrizzleAuthzStore(
    { ...rowsOf(db), transaction: fn => db.transaction(tx => fn(rowsOf(tx))) },
    options,
  )
}
