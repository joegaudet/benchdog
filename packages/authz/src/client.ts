import type { Authz } from './authz.js'
import type { Check, Context, Principal } from './types.js'

/** The decisions that the server sends with the page (A9). Front ends only read them. */
export interface DecisionsPayload {
  /** The signed-in principal, with no attributes, or null. */
  principal: (Pick<Principal, 'id' | 'kind' | 'roles'> & { tenant?: string }) | null
  /** `decisionKey(action, kind, id?)` → allow. */
  decisions: Record<string, boolean>
}

/** The key of a decision: `action:kind` or `action:kind:id`. */
export const decisionKey = (action: string, kind: string, id?: string): string =>
  id === undefined ? `${action}:${kind}` : `${action}:${kind}:${id}`

/**
 * On the server: the decisions of the checks, for the page. A check with no resource id is a
 * decision for the kind (the front end uses it for any id with no decision of its own).
 */
export async function decisionsFor(
  authz: Authz,
  principal: Principal | null,
  checks: Check[],
  context: Context = {},
): Promise<DecisionsPayload> {
  if (!principal) return { principal: null, decisions: {} }
  const got = await authz.canMany(principal, checks, context)
  const decisions: Record<string, boolean> = {}
  checks.forEach((c, i) => {
    decisions[decisionKey(c.action, c.resource.kind, c.resource.id)] = got[i]!.allow
  })
  return {
    principal: {
      id: principal.id,
      kind: principal.kind,
      roles: [...principal.roles],
      ...(principal.tenant === undefined ? {} : { tenant: principal.tenant }),
    },
    decisions,
  }
}

/**
 * In the browser: the decisions of the server. The UI shows or hides controls with them. It
 * never enforces: the server checks each request again (decision 5). A missing decision is no.
 */
export class AuthzClient {
  #payload: DecisionsPayload
  readonly #listeners = new Set<() => void>()

  constructor(payload: DecisionsPayload = { principal: null, decisions: {} }) {
    this.#payload = payload
  }

  get principal(): DecisionsPayload['principal'] {
    return this.#payload.principal
  }

  get signedIn(): boolean {
    return this.#payload.principal !== null
  }

  /** The decision for the resource id, else for the kind, else no. */
  can(action: string, kind: string, id?: string): boolean {
    const { decisions } = this.#payload
    if (id !== undefined) {
      const own = decisions[decisionKey(action, kind, id)]
      if (own !== undefined) return own
    }
    return decisions[decisionKey(action, kind)] ?? false
  }

  /** New decisions from the server (after a sign-in, a sign-out or an org switch). */
  set(payload: DecisionsPayload): void {
    this.#payload = payload
    for (const listener of [...this.#listeners]) listener()
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }
}
