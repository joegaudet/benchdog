import {
  CODE_AUDIT,
  grantRecord,
  hashCanonical,
  nextAuthzAuditEntry,
  roleRecord,
} from '@benchdog-ts/authz'
import type {
  AuthzAuditAction,
  AuthzAuditEntry,
  AuthzStore,
  Grant,
  RoleDefinition,
  StoreAuditInput,
} from '@benchdog-ts/authz'

/** The row operations that the store needs. Each dialect gives them (`pg.ts`, `mysql.ts`, `sqlite.ts`). */
export interface AuthzRows {
  lastAudit(): Promise<string | undefined>
  insertAudit(row: { seq: number; hash: string; at: Date; data: string }): Promise<void>
  audit(): Promise<string[]>
  hasGrant(id: string): Promise<boolean>
  insertGrant(row: { id: string; subject: string; data: string }): Promise<void>
  deleteGrant(id: string): Promise<void>
  grants(subject?: string): Promise<string[]>
  role(name: string): Promise<string | undefined>
  roles(): Promise<{ name: string; data: string }[]>
  putRole(name: string, data: string): Promise<void>
  deleteRole(name: string): Promise<void>
}

export interface AuthzDatabase extends AuthzRows {
  transaction<R>(fn: (rows: AuthzRows) => Promise<R>): Promise<R>
}

export interface DrizzleAuthzStoreOptions {
  clock?: () => number
  maxRetries?: number
}

// A unique key (two writers took the same seq), a serialization failure, a deadlock or a lock.
const CONFLICT =
  /unique|duplicate|23505|40001|40P01|ER_DUP_ENTRY|ER_LOCK_DEADLOCK|deadlock|SQLITE_BUSY|database is locked|SQLITE_CONSTRAINT/i
const isConflict = (e: unknown): boolean => {
  for (let x: unknown = e; x && typeof x === 'object'; x = (x as { cause?: unknown }).cause) {
    const { code, message } = x as { code?: unknown; message?: unknown }
    if (CONFLICT.test(`${String(code ?? '')} ${String(message ?? '')}`)) return true
  }
  return false
}
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** The row id of a grant: the SHA-256 of its canonical record. */
export const grantId = (grant: Grant): Promise<string> => hashCanonical(grantRecord(grant))

/**
 * The Benchdog Authz store on Drizzle (SPEC 11.10). Each change is one transaction: it appends
 * the next audit entry first (the primary key `seq` stops a second writer), then the change.
 */
export class DrizzleAuthzStore implements AuthzStore {
  readonly #db: AuthzDatabase
  readonly #clock: () => number
  readonly #maxRetries: number

  constructor(db: AuthzDatabase, options: DrizzleAuthzStoreOptions = {}) {
    this.#db = db
    this.#clock = options.clock ?? Date.now
    this.#maxRetries = options.maxRetries ?? 20
  }

  async #change(
    fn: (
      rows: AuthzRows,
      write: (
        action: AuthzAuditAction,
        before: Record<string, unknown> | null,
        after: Record<string, unknown> | null,
      ) => Promise<void>,
    ) => Promise<void>,
    input: StoreAuditInput = CODE_AUDIT,
  ): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.#db.transaction(rows =>
          fn(rows, async (action, before, after) => {
            const lastData = await rows.lastAudit()
            const last = lastData ? (JSON.parse(lastData) as AuthzAuditEntry) : undefined
            const entry = await nextAuthzAuditEntry(
              last,
              action,
              before,
              after,
              input,
              this.#clock(),
            )
            await rows.insertAudit({
              seq: entry.seq,
              hash: entry.hash,
              at: new Date(entry.at),
              data: JSON.stringify(entry),
            })
          }),
        )
      } catch (e) {
        if (attempt >= this.#maxRetries || !isConflict(e)) throw e
        await pause(Math.random() * 10 * (attempt + 1))
      }
    }
  }

  async grantsFor(subject: string): Promise<Grant[]> {
    return (await this.#db.grants(subject)).map(d => JSON.parse(d) as Grant)
  }

  async list(): Promise<Grant[]> {
    return (await this.#db.grants()).map(d => JSON.parse(d) as Grant)
  }

  async grant(grant: Grant, audit?: StoreAuditInput): Promise<void> {
    const id = await grantId(grant)
    const record = grantRecord(grant)
    await this.#change(async (rows, write) => {
      if (await rows.hasGrant(id)) return
      await write('authz.grant.create', null, record)
      await rows.insertGrant({ id, subject: grant.subject, data: JSON.stringify(record) })
    }, audit)
  }

  async revoke(grant: Grant, audit?: StoreAuditInput): Promise<void> {
    const id = await grantId(grant)
    await this.#change(async (rows, write) => {
      if (!(await rows.hasGrant(id))) return
      await write('authz.grant.delete', grantRecord(grant), null)
      await rows.deleteGrant(id)
    }, audit)
  }

  async roles(): Promise<Record<string, RoleDefinition>> {
    return Object.fromEntries(
      (await this.#db.roles()).map(r => [r.name, JSON.parse(r.data) as RoleDefinition]),
    )
  }

  async putRole(name: string, role: RoleDefinition, audit?: StoreAuditInput): Promise<void> {
    const { name: _name, ...definition } = roleRecord(name, role)
    await this.#change(async (rows, write) => {
      const old = await rows.role(name)
      await write(
        old ? 'authz.role.update' : 'authz.role.create',
        old ? roleRecord(name, JSON.parse(old) as RoleDefinition) : null,
        roleRecord(name, role),
      )
      await rows.putRole(name, JSON.stringify(definition))
    }, audit)
  }

  async deleteRole(name: string, audit?: StoreAuditInput): Promise<void> {
    await this.#change(async (rows, write) => {
      const old = await rows.role(name)
      if (!old) return
      await write('authz.role.delete', roleRecord(name, JSON.parse(old) as RoleDefinition), null)
      await rows.deleteRole(name)
    }, audit)
  }

  async auditLog(): Promise<AuthzAuditEntry[]> {
    return (await this.#db.audit()).map(d => JSON.parse(d) as AuthzAuditEntry)
  }
}
