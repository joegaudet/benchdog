import { verifyAuthzAuditChain } from '@benchdog-ts/authz'
import { authzStoreContract } from '@benchdog-ts/authz-tests'

import type { DrizzleAuthzStore } from '../src/index.js'

/** Runs the authz store contract. `reset` empties the three tables and gives a new store. */
export function drizzleStoreContract(name: string, reset: () => Promise<DrizzleAuthzStore>): void {
  authzStoreContract(`DrizzleAuthzStore (${name})`, reset, verifyAuthzAuditChain)
}

export const TABLES = [
  'benchdog_authz_grants',
  'benchdog_authz_roles',
  'benchdog_authz_audit_entries',
]

/** The same server with the database `<name>_authz_drizzle`, so the tests do not share tables. */
export function ownDatabase(url: string): { url: string; name: string } {
  const u = new URL(url)
  const name = `${u.pathname.replace(/^\//, '').replace(/\/$/, '')}_authz_drizzle`
  u.pathname = `/${name}`
  return { url: u.toString(), name }
}

export function requiredUrl(name: string): string {
  const url = process.env[name]
  if (!url) throw new Error(`Set ${name} to run these tests (CONTRIBUTING.md, "Databases").`)
  return url
}
