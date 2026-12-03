import { decide, plan } from './decide.js'
import { jsonEqual } from './condition.js'
import type { Grant, GrantStore, Policy, PolicyEngine } from './types.js'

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

/** A grant store in memory. */
export class MemoryGrantStore implements GrantStore {
  #grants: Grant[] = []

  grantsFor(subject: string): Promise<Grant[]> {
    return Promise.resolve(this.#grants.filter(g => g.subject === subject))
  }

  grant(grant: Grant): Promise<void> {
    if (!this.#grants.some(g => sameGrant(g, grant))) this.#grants.push(structuredClone(grant))
    return Promise.resolve()
  }

  revoke(grant: Grant): Promise<void> {
    this.#grants = this.#grants.filter(g => !sameGrant(g, grant))
    return Promise.resolve()
  }

  list(): Promise<Grant[]> {
    return Promise.resolve(structuredClone(this.#grants))
  }
}

/** Two grants are the same when all their fields are equal (the effect defaults to allow). */
export const sameGrant = (a: Grant, b: Grant): boolean =>
  jsonEqual({ effect: 'allow', ...a }, { effect: 'allow', ...b })
