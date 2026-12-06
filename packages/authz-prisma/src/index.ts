import {
  CODE_AUDIT,
  buildFilter,
  grantRecord,
  hashCanonical,
  nextAuthzAuditEntry,
  roleRecord,
} from '@benchdog-ts/authz'
import type {
  AuthzAuditAction,
  AuthzAuditEntry,
  AuthzStore,
  FilterFields,
  Grant,
  QueryPlan,
  RoleDefinition,
  StoreAuditInput,
} from '@benchdog-ts/authz'

interface GrantRow {
  id: string
  subject: string
  data: string
}

interface RoleRow {
  name: string
  data: string
}

interface AuditRow {
  seq: number
  hash: string
  at: Date
  data: string
}

/** The parts of a generated Prisma client that the authz store uses. */
export interface BenchdogAuthzPrismaModels {
  benchdogAuthzGrant: {
    findMany(args?: { where?: { subject: string } }): Promise<GrantRow[]>
    findUnique(args: { where: { id: string } }): Promise<GrantRow | null>
    create(args: { data: GrantRow }): Promise<unknown>
    delete(args: { where: { id: string } }): Promise<unknown>
  }
  benchdogAuthzRole: {
    findMany(): Promise<RoleRow[]>
    findUnique(args: { where: { name: string } }): Promise<RoleRow | null>
    upsert(args: {
      where: { name: string }
      create: RoleRow
      update: { data: string }
    }): Promise<unknown>
    delete(args: { where: { name: string } }): Promise<unknown>
  }
  benchdogAuthzAuditEntry: {
    findFirst(args: { orderBy: { seq: 'desc' } }): Promise<AuditRow | null>
    findMany(args: { orderBy: { seq: 'asc' } }): Promise<AuditRow[]>
    create(args: { data: AuditRow }): Promise<unknown>
  }
}

/** A generated Prisma client with the Benchdog Authz models (`prisma/benchdog-authz.prisma`). */
export interface BenchdogAuthzPrismaClient extends BenchdogAuthzPrismaModels {
  $transaction<R>(fn: (tx: BenchdogAuthzPrismaModels) => Promise<R>): Promise<R>
}

export interface PrismaAuthzStoreOptions {
  clock?: () => number
  /** How many times to try a write again after a conflict with another writer. */
  maxRetries?: number
}

// P2002: unique key (two writers took the same seq). P2034: write conflict or deadlock.
const RETRY_CODES = new Set(['P2002', 'P2034'])
const isConflict = (e: unknown): boolean => {
  if (!e || typeof e !== 'object') return false
  if ('code' in e && typeof e.code === 'string' && RETRY_CODES.has(e.code)) return true
  const message = 'message' in e && typeof e.message === 'string' ? e.message : ''
  return /deadlock|database is locked|could not serialize|SQLITE_BUSY/i.test(message)
}
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** The row id of a grant: the SHA-256 of its canonical record. */
export const grantId = (grant: Grant): Promise<string> => hashCanonical(grantRecord(grant))

const toGrant = (row: GrantRow): Grant => JSON.parse(row.data) as Grant

/**
 * The Benchdog Authz store on Prisma (SPEC 11.10). Each change is one transaction: it appends
 * the next audit entry and makes the change. The primary key of the audit table (`seq`) stops
 * two writers from taking the same entry; the loser tries again.
 */
export class PrismaAuthzStore implements AuthzStore {
  readonly #prisma: BenchdogAuthzPrismaClient
  readonly #clock: () => number
  readonly #maxRetries: number

  constructor(prisma: BenchdogAuthzPrismaClient, options: PrismaAuthzStoreOptions = {}) {
    this.#prisma = prisma
    this.#clock = options.clock ?? Date.now
    this.#maxRetries = options.maxRetries ?? 20
  }

  async #change(
    fn: (
      tx: BenchdogAuthzPrismaModels,
      audit: (
        action: AuthzAuditAction,
        before: Record<string, unknown> | null,
        after: Record<string, unknown> | null,
      ) => Promise<void>,
    ) => Promise<void>,
    input: StoreAuditInput = CODE_AUDIT,
  ): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.#prisma.$transaction(tx =>
          fn(tx, async (action, before, after) => {
            const lastRow = await tx.benchdogAuthzAuditEntry.findFirst({ orderBy: { seq: 'desc' } })
            const last = lastRow ? (JSON.parse(lastRow.data) as AuthzAuditEntry) : undefined
            const entry = await nextAuthzAuditEntry(
              last,
              action,
              before,
              after,
              input,
              this.#clock(),
            )
            // The entry goes in first: if another writer took this seq, the change stops here.
            await tx.benchdogAuthzAuditEntry.create({
              data: {
                seq: entry.seq,
                hash: entry.hash,
                at: new Date(entry.at),
                data: JSON.stringify(entry),
              },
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
    return (await this.#prisma.benchdogAuthzGrant.findMany({ where: { subject } })).map(toGrant)
  }

  async list(): Promise<Grant[]> {
    return (await this.#prisma.benchdogAuthzGrant.findMany()).map(toGrant)
  }

  async grant(grant: Grant, audit?: StoreAuditInput): Promise<void> {
    const id = await grantId(grant)
    const record = grantRecord(grant)
    await this.#change(async (tx, write) => {
      if (await tx.benchdogAuthzGrant.findUnique({ where: { id } })) return
      await write('authz.grant.create', null, record)
      await tx.benchdogAuthzGrant.create({
        data: { id, subject: grant.subject, data: JSON.stringify(record) },
      })
    }, audit)
  }

  async revoke(grant: Grant, audit?: StoreAuditInput): Promise<void> {
    const id = await grantId(grant)
    await this.#change(async (tx, write) => {
      if (!(await tx.benchdogAuthzGrant.findUnique({ where: { id } }))) return
      await write('authz.grant.delete', grantRecord(grant), null)
      await tx.benchdogAuthzGrant.delete({ where: { id } })
    }, audit)
  }

  async roles(): Promise<Record<string, RoleDefinition>> {
    const rows = await this.#prisma.benchdogAuthzRole.findMany()
    return Object.fromEntries(rows.map(row => [row.name, JSON.parse(row.data) as RoleDefinition]))
  }

  async putRole(name: string, role: RoleDefinition, audit?: StoreAuditInput): Promise<void> {
    const { name: _name, ...definition } = roleRecord(name, role)
    const data = JSON.stringify(definition)
    await this.#change(async (tx, write) => {
      const old = await tx.benchdogAuthzRole.findUnique({ where: { name } })
      await write(
        old ? 'authz.role.update' : 'authz.role.create',
        old ? roleRecord(name, JSON.parse(old.data) as RoleDefinition) : null,
        roleRecord(name, role),
      )
      await tx.benchdogAuthzRole.upsert({
        where: { name },
        create: { name, data },
        update: { data },
      })
    }, audit)
  }

  async deleteRole(name: string, audit?: StoreAuditInput): Promise<void> {
    await this.#change(async (tx, write) => {
      const old = await tx.benchdogAuthzRole.findUnique({ where: { name } })
      if (!old) return
      await write(
        'authz.role.delete',
        roleRecord(name, JSON.parse(old.data) as RoleDefinition),
        null,
      )
      await tx.benchdogAuthzRole.delete({ where: { name } })
    }, audit)
  }

  async auditLog(): Promise<AuthzAuditEntry[]> {
    const rows = await this.#prisma.benchdogAuthzAuditEntry.findMany({ orderBy: { seq: 'asc' } })
    return rows.map(row => JSON.parse(row.data) as AuthzAuditEntry)
  }
}

/** A Prisma `where` object. Give it to `findMany({ where })` of your model. */
export type PrismaWhere = { [key: string]: unknown }

/**
 * Turns a query plan (`authz.scope(...)`) into a Prisma `where` (A7). `fields` names the model
 * field of each reference: `{ 'resource.id': 'id', 'resource.attributes.ownerId': 'ownerId' }`.
 * The null rules of SPEC 11.3 hold (a missing value is null). Throws `UnsupportedPlanError` when
 * the plan cannot be a filter; then check each record with `authz.can`.
 *
 * ```ts
 * const where = planToPrismaWhere(await authz.scope(principal, 'read', 'invoice'), fields)
 * const invoices = await prisma.invoice.findMany({ where: where as Prisma.InvoiceWhereInput })
 * ```
 */
export function planToPrismaWhere(plan: QueryPlan, fields: FilterFields): PrismaWhere {
  return buildFilter<PrismaWhere>(plan, fields, {
    always: () => ({}),
    never: () => ({ OR: [] }),
    and: parts => ({ AND: parts }),
    or: parts => ({ OR: parts }),
    compare: (field, op, value) => {
      switch (op) {
        case 'eq':
          return { [field]: value }
        case 'ne':
          return { [field]: { not: value } }
        case 'isNull':
          return { [field]: null }
        case 'notNull':
          return { [field]: { not: null } }
        default:
          return { [field]: { [op]: value } }
      }
    },
  })
}
