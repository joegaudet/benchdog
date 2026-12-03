import Service from '@ember/service'
import { tracked } from '@glimmer/tracking'
import { registerDestructor } from '@ember/destroyable'
import type Owner from '@ember/owner'
import { AuthzClient } from '@benchdog-ts/authz'
import type { DecisionsPayload } from '@benchdog-ts/authz'

/** The id of the `<script type="application/json">` with the decisions of the server. */
export const DECISIONS_ELEMENT_ID = 'benchdog-authz'

/** Reads the decisions that the server put in the page, or none. */
export function readDecisions(doc: Document | undefined = globalThis.document): DecisionsPayload {
  const text = doc?.getElementById(DECISIONS_ELEMENT_ID)?.textContent
  if (!text) return { principal: null, decisions: {} }
  return JSON.parse(text) as DecisionsPayload
}

/**
 * The decisions of the server for the UI (Benchdog Authz). Templates that read a decision
 * render again when the decisions change. It never enforces: the server checks each request
 * again (decision 5). Register it in your app: `export { default } from
 * '@benchdog-ts/ember/services/authz'` in `app/services/authz.ts`.
 */
export default class AuthzService extends Service {
  /** Changes after each update of the decisions, so readers re-render. */
  @tracked private revision = 0

  #client: AuthzClient
  #unsubscribe: () => void

  constructor(owner: Owner) {
    super(owner)
    this.#client = new AuthzClient(readDecisions())
    this.#unsubscribe = this.#client.subscribe(() => this.revision++)
    registerDestructor(this, () => this.#unsubscribe())
  }

  /** The client. Give it to code that is not in a template. */
  get client(): AuthzClient {
    return this.#client
  }

  /** Uses another client, for example one that a session bridge updates (A14). */
  use(client: AuthzClient): void {
    this.#unsubscribe()
    this.#client = client
    this.#unsubscribe = client.subscribe(() => this.revision++)
    this.revision++
  }

  /** New decisions from the server. */
  update(payload: DecisionsPayload): void {
    this.#client.set(payload)
  }

  /** Does the decision of the server allow `action` on the resource? No decision is no. */
  can(action: string, kind: string, id?: string): boolean {
    void this.revision
    return this.#client.can(action, kind, id)
  }

  get principal(): DecisionsPayload['principal'] {
    void this.revision
    return this.#client.principal
  }

  get signedIn(): boolean {
    return this.principal !== null
  }
}

declare module '@ember/service' {
  interface Registry {
    authz: AuthzService
  }
}
