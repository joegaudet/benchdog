import { asc, desc, eq } from 'drizzle-orm'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'

import { pgAuthzAudit as audit, pgAuthzGrants as grants, pgAuthzRoles as roles } from './tables.js'
import { DrizzleAuthzStore } from './store.js'
import type { AuthzRows, DrizzleAuthzStoreOptions } from './store.js'

const rowsOf = <H extends PgQueryResultHKT, S extends Record<string, unknown>>(
  db: PgDatabase<H, S>,
): AuthzRows => ({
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

/** The authz store on a Drizzle PostgreSQL database (node-postgres, postgres.js, Neon, PGlite). */
export function pgAuthzStore<H extends PgQueryResultHKT, S extends Record<string, unknown>>(
  db: PgDatabase<H, S>,
  options?: DrizzleAuthzStoreOptions,
): DrizzleAuthzStore {
  return new DrizzleAuthzStore(
    { ...rowsOf(db), transaction: fn => db.transaction(tx => fn(rowsOf(tx))) },
    options,
  )
}
