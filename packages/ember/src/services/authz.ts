import Service from '@ember/service'
import { tracked } from '@glimmer/tracking'
import { registerDestructor } from '@ember/destroyable'
import { getOwner } from '@ember/owner'
import type Owner from '@ember/owner'
import type RouterService from '@ember/routing/router-service'
import type Transition from '@ember/routing/transition'
import { waitForPromise } from '@ember/test-waiters'
import { AuthzClient } from '@benchdog-ts/authz'
import type { DecisionsPayload } from '@benchdog-ts/authz'

import type { SessionBridge } from '../authz/bridges.ts'
import { questionsFor, routesOf } from '../authz/router.ts'
import type { GuardedRoute, Question, RouteRequirement } from '../authz/router.ts'

/** The id of the `<script type="application/json">` with the decisions of the server. */
export const DECISIONS_ELEMENT_ID = 'benchdog-authz'

const NOBODY: DecisionsPayload = { principal: null, decisions: {} }

/** Reads the decisions that the server put in the page, or none. */
export function readDecisions(doc: Document | undefined = globalThis.document): DecisionsPayload {
  const text = doc?.getElementById(DECISIONS_ELEMENT_ID)?.textContent
  if (!text) return NOBODY
  return JSON.parse(text) as DecisionsPayload
}

export interface AuthzConnectOptions {
  bridge: SessionBridge
  /** Gets the decisions of the server for a token, for example with `decisionsEndpoint`. */
  load(token: string): Promise<DecisionsPayload>
}

/** Why the guard or the data layer stopped the user. */
export interface AuthzDenial {
  reason: 'sign-in' | 'forbidden'
  /** The route name, when a transition was stopped. */
  route?: string
  /** The URL, when a request got 401 or 403. */
  url?: string
}

export interface AuthzRouterOptions {
  /** The route for a user who is not signed in. */
  signInRoute: string
  /** The route for a signed-in user that the decisions do not allow. */
  forbiddenRoute: string
  /** Routes that the host declares by name (for example, the routes of an engine). */
  routes?: Record<string, RouteRequirement>
  /**
   * Called on each denial. Return false to stop the default (go to the sign-in or forbidden
   * route).
   */
  onDenied?(denial: AuthzDenial): boolean | void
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
  /** True while the service gets new decisions from the server. */
  @tracked loading = false

  #client: AuthzClient
  #unsubscribe: () => void
  #session: { options: AuthzConnectOptions; unsubscribe: () => void } | null = null
  #pending: Promise<void> = Promise.resolve()
  #router: { options: AuthzRouterOptions; teardown: () => void } | null = null
  #declared: Record<string, RouteRequirement> = {}
  /** The transition that waits for a sign-in. */
  #retry: Transition | null = null

  constructor(owner: Owner) {
    super(owner)
    this.#client = new AuthzClient(readDecisions())
    this.#unsubscribe = this.#client.subscribe(() => this.revision++)
    registerDestructor(this, () => {
      this.#unsubscribe()
      this.#session?.unsubscribe()
      this.#router?.teardown()
    })
  }

  /** The client. Give it to code that is not in a template. */
  get client(): AuthzClient {
    return this.#client
  }

  /** Uses another client. */
  use(client: AuthzClient): void {
    this.#unsubscribe()
    this.#client = client
    this.#unsubscribe = client.subscribe(() => this.revision++)
    this.revision++
  }

  /** New decisions from the server. */
  update(payload: DecisionsPayload): void {
    this.#client.set(payload)
    if (!this.loading) this.#retryAfterSignIn()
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

  // Session --------------------------------------------------------------------------------

  /**
   * Connects a session bridge. The service gets new decisions now, and each time the session
   * changes (sign in, sign out, org switch). A second call replaces the first bridge.
   */
  connect(options: AuthzConnectOptions): Promise<void> {
    this.#session?.unsubscribe()
    const unsubscribe = options.bridge.subscribe(() => void this.refresh())
    this.#session = { options, unsubscribe }
    return this.refresh()
  }

  /** The bridge, when one is connected. */
  get bridge(): SessionBridge | null {
    return this.#session?.options.bridge ?? null
  }

  /** The bearer token of the session, or null. */
  async token(): Promise<string | null> {
    return this.#session ? this.#session.options.bridge.token() : null
  }

  /** Gets new decisions from the server for the session. */
  refresh(): Promise<void> {
    const session = this.#session
    if (!session) return Promise.resolve()
    this.loading = true
    const run = this.#pending.then(async () => {
      try {
        const token = await session.options.bridge.token()
        this.update(token ? await session.options.load(token) : NOBODY)
      } finally {
        if (this.#pending === run) this.loading = false
      }
      if (!this.loading) this.#retryAfterSignIn()
    })
    this.#pending = run
    return waitForPromise(run)
  }

  /** Resolves when no refresh is running. */
  ready(): Promise<void> {
    return this.#pending
  }

  /** Starts the sign-in flow: the flow of the bridge, else the sign-in route. */
  async signIn(): Promise<void> {
    if (this.#deny({ reason: 'sign-in' }) && this.#session?.options.bridge.signIn)
      await this.#session.options.bridge.signIn()
  }

  async signOut(): Promise<void> {
    await this.#session?.options.bridge.signOut?.()
    await this.refresh()
  }

  /** For the data layer: the server gave 401. The session is old or missing. */
  async unauthorized(url?: string): Promise<void> {
    await this.refresh()
    if (this.#deny({ reason: 'sign-in', ...(url ? { url } : {}) }))
      await this.#session?.options.bridge.signIn?.()
  }

  /** For the data layer: the server gave 403. */
  forbidden(url?: string): void {
    this.#deny({ reason: 'forbidden', ...(url ? { url } : {}) })
  }

  // Router ---------------------------------------------------------------------------------

  /** Routes that the host declares by name. Engine routes use their full names. */
  declare(routes: Record<string, RouteRequirement>): void {
    this.#declared = { ...this.#declared, ...routes }
    this.revision++
  }

  /**
   * Adds the guard to the router service: one guard for all routes, nested routes, transitions
   * that change only query params, and engines. Call it in an instance initializer, so that it
   * sees the first transition.
   */
  setupRouter(options: AuthzRouterOptions): void {
    this.#router?.teardown()
    if (options.routes) this.declare(options.routes)
    const router = this.#routerService
    const willChange = (t: Transition) => this.#willChange(t)
    const didChange = (t: Transition) => this.#didChange(t)
    router.on('routeWillChange', willChange)
    router.on('routeDidChange', didChange)
    this.#router = {
      options,
      teardown: () => {
        router.off('routeWillChange', willChange)
        router.off('routeDidChange', didChange)
      },
    }
  }

  /**
   * Does the guard allow the route with these models? For links and menus. The checks that
   * need a model use the last model, when it is an object.
   */
  canVisit(routeName: string, ...models: unknown[]): boolean {
    void this.revision
    const router = this.#routerService
    const url = router.urlFor(routeName, ...(models as never[]))
    const routes = routesOf(router.recognize(url))
    const last = models.at(-1)
    if (routes.length && typeof last === 'object' && last !== null) routes.at(-1)!.model = last
    const questions = [
      ...questionsFor(routes, this.#declared, false),
      ...questionsFor(routes, this.#declared, true),
    ]
    return questions.length === 0 || (this.signedIn && questions.every(q => this.#allows(q)))
  }

  get #routerService(): RouterService {
    const owner = getOwner(this)
    if (!owner) throw new Error('The authz service has no owner')
    return owner.lookup('service:router') as RouterService
  }

  #allows(q: Question): boolean {
    const principal = this.#client.principal
    if (!principal) return false
    if (q.tenant !== undefined && principal.tenant !== q.tenant) return false
    return this.#client.can(q.action, q.kind, q.id)
  }

  #exempt(routes: GuardedRoute[]): boolean {
    const o = this.#router?.options
    return !o || routes.some(r => r.name === o.signInRoute || r.name === o.forbiddenRoute)
  }

  #willChange(transition: Transition): void {
    if (transition.isAborted) return
    const routes = routesOf(transition.to)
    if (this.#exempt(routes)) return
    const questions = questionsFor(routes, this.#declared, false)
    if (questions.length === 0) return
    if (this.loading) {
      // The decisions are not here yet: wait for them, then try again.
      transition.abort()
      void waitForPromise(this.ready().then(() => transition.retry()))
      return
    }
    const route = routes.at(-1)!.name
    // A new transition to the sign-in or forbidden route replaces this one. When `onDenied`
    // stops the redirect, the guard aborts the transition.
    if (!this.#client.principal) {
      this.#retry = transition
      if (this.#deny({ reason: 'sign-in', route })) void this.#session?.options.bridge.signIn?.()
      else transition.abort()
      return
    }
    if (!questions.every(q => this.#allows(q)) && !this.#deny({ reason: 'forbidden', route }))
      transition.abort()
  }

  #didChange(transition: Transition): void {
    const routes = routesOf(transition.to)
    if (this.#exempt(routes)) return
    const questions = questionsFor(routes, this.#declared, true)
    if (questions.length && !questions.every(q => this.#allows(q)))
      this.#deny({ reason: 'forbidden', route: routes.at(-1)!.name })
  }

  /** Runs `onDenied` and, unless it gives false, goes to the route. True when it went. */
  #deny(denial: AuthzDenial): boolean {
    const o = this.#router?.options
    if (!o) return true
    if (o.onDenied?.(denial) === false) return false
    this.#routerService.transitionTo(denial.reason === 'sign-in' ? o.signInRoute : o.forbiddenRoute)
    return true
  }

  #retryAfterSignIn(): void {
    const t = this.#retry
    if (!t || !this.#client.principal) return
    this.#retry = null
    t.retry()
  }
}

declare module '@ember/service' {
  interface Registry {
    authz: AuthzService
  }
}
