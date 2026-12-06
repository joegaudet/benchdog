import { CODE_AUDIT, grantRecord, nextAuthzAuditEntry } from './audit.js'
import type { AuthzAuditAction, AuthzAuditEntry } from './audit.js'
import { decide, plan } from './decide.js'
import { jsonEqual } from './condition.js'
import type {
  AuthzStore,
  Grant,
  Policy,
  PolicyEngine,
  RoleDefinition,
  StoreAuditInput,
} from './types.js'

/**
 * The reference engine: SPEC 11.5 and 11.7 in process, with no engine library. Use it in tests,
 * or when a host does not need Casbin, Cerbos, OPA or OpenFGA.
 */
export function memoryEngine(policy: Policy, options: { explain?: boolean } = {}): PolicyEngine {
  return {
    check: (p, action, r, ctx) => Promise.resolve(decide(policy, p, action, r, ctx, options)),
    checkMany: (p, checks, ctx) =>
      Promise.resolve(checks.map(c => decide(policy, p, c.action, c.resource, ctx, options))),
    plan: (p, action, kind, ctx) => Promise.resolve(plan(policy, p, action, kind, ctx)),
  }
}

/** An authz store in memory: grants, roles and the audit chain (SPEC 11.10). */
export class MemoryGrantStore implements AuthzStore {
  #grants: Grant[] = []
  #roles = new Map<string, RoleDefinition>()
  #log: AuthzAuditEntry[] = []
  readonly #clock: () => number
  // The changes run one after the other, so two changes cannot take the same audit seq.
  #queue: Promise<unknown> = Promise.resolve()

  #serial(fn: () => Promise<void>): Promise<void> {
    const next = this.#queue.then(fn)
    this.#queue = next.catch(() => undefined)
    return next
  }

  constructor(options: { clock?: () => number } = {}) {
    this.#clock = options.clock ?? Date.now
  }

  async #audit(
    action: AuthzAuditAction,
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
    input: StoreAuditInput = CODE_AUDIT,
  ) {
    this.#log.push(
      await nextAuthzAuditEntry(this.#log.at(-1), action, before, after, input, this.#clock()),
    )
  }

  grantsFor(subject: string): Promise<Grant[]> {
    return Promise.resolve(structuredClone(this.#grants.filter(g => g.subject === subject)))
  }

  grant(grant: Grant, audit?: StoreAuditInput): Promise<void> {
    return this.#serial(async () => {
      if (this.#grants.some(g => sameGrant(g, grant))) return
      this.#grants.push(structuredClone(grant))
      await this.#audit('authz.grant.create', null, grantRecord(grant), audit)
    })
  }

  revoke(grant: Grant, audit?: StoreAuditInput): Promise<void> {
    return this.#serial(async () => {
      const before = this.#grants.length
      this.#grants = this.#grants.filter(g => !sameGrant(g, grant))
      if (this.#grants.length !== before)
        await this.#audit('authz.grant.delete', grantRecord(grant), null, audit)
    })
  }

  list(): Promise<Grant[]> {
    return Promise.resolve(structuredClone(this.#grants))
  }

  roles(): Promise<Record<string, RoleDefinition>> {
    return Promise.resolve(structuredClone(Object.fromEntries(this.#roles)))
  }

  putRole(name: string, role: RoleDefinition, audit?: StoreAuditInput): Promise<void> {
    return this.#serial(async () => {
      const old = this.#roles.get(name)
      this.#roles.set(name, structuredClone(role))
      await this.#audit(
        old ? 'authz.role.update' : 'authz.role.create',
        old ? roleRecord(name, old) : null,
        roleRecord(name, role),
        audit,
      )
    })
  }

  deleteRole(name: string, audit?: StoreAuditInput): Promise<void> {
    return this.#serial(async () => {
      const old = this.#roles.get(name)
      if (!old) return
      this.#roles.delete(name)
      await this.#audit('authz.role.delete', roleRecord(name, old), null, audit)
    })
  }

  auditLog(): Promise<AuthzAuditEntry[]> {
    return Promise.resolve(structuredClone(this.#log))
  }
}

/** A role as the audit chain keeps it. */
export const roleRecord = (name: string, role: RoleDefinition): Record<string, unknown> => ({
  name,
  permissions: [...role.permissions],
  ...(role.description === undefined ? {} : { description: role.description }),
})

/** Two grants are the same when all their fields are equal (the effect defaults to allow). */
export const sameGrant = (a: Grant, b: Grant): boolean => jsonEqual(grantRecord(a), grantRecord(b))
