import Service from '@ember/service'
import { waitForPromise } from '@ember/test-waiters'
import type {
  Approval,
  AuditEntry,
  ChainResult,
  Expression,
  Flag,
  FlagSet,
  FlagUsage,
} from '@benchdog-ts/core'
import type { References } from '@benchdog-ts/admin-api'

export type Role = 'viewer' | 'editor' | 'approver' | 'admin'

export interface Environment {
  name: string
  protected: boolean
  promotesTo: string | null
}

export interface Me {
  user: { id: string; name?: string }
  roles: Record<string, Role>
}

/** A group that a flag can name. `registered` says that the app has it in code. */
export interface AudienceGroup {
  key: string
  description?: string
  registered: boolean
  flags: string[]
}

export interface AudienceActorType {
  type: string
  label?: string
  lookup: boolean
}

export interface Audience {
  groups: AudienceGroup[]
  actorTypes: AudienceActorType[]
  actorLookup: boolean
}

/** An actor that the lookup of the host found. */
export interface ActorMatch {
  id: string
  name?: string
  note?: string
}

/** A role of the host app (SPEC 11.2). */
export interface AuthzRole {
  permissions: string[]
  description?: string
}

export interface AuthzRoles {
  code: Record<string, AuthzRole>
  store: Record<string, AuthzRole>
  roles: Record<string, AuthzRole>
}

/** A grant (SPEC 11.4). */
export interface AuthzGrant {
  subject: string
  role: string
  effect?: 'allow' | 'deny'
  tenant?: string
  resource?: { kind: string; id: string }
}

/** A decision with its explain trace (SPEC 11.5, 11.6). */
export interface AuthzDecision {
  allow: boolean
  reason: string
  policy?: string
  trace?: { step: string; name: string; matched: boolean }[]
}

/** An error from the API (RFC 9457 problem). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>

const DEMO = 'demo:memory'
const meta = () =>
  document.querySelector<HTMLMetaElement>('meta[name="benchdog-api"]')?.content ?? ''

/** The API path: the `benchdog-api` meta tag, else `api/` next to the page. */
const defaultBase = (): string => {
  const path = meta() === DEMO ? '' : meta()
  return new URL(path || 'api/', document.baseURI.replace(/#.*$/, '')).href.replace(/\/$/, '')
}

/** The Benchdog admin API (`spec/openapi.yaml`). Every write records the dashboard as its source. */
export default class ApiService extends Service {
  base = defaultBase()
  fetch: Fetch = (url, init) => globalThis.fetch(url, init)

  /** Is this page the live demo (`<meta name="benchdog-api" content="demo:memory">`)? */
  get demoRequested(): boolean {
    return meta() === DEMO
  }

  #demo: Promise<void> | undefined

  /**
   * Runs the real admin API on a store in memory in this page, with seeded flags. It starts one
   * time only: the application route calls it again on each refresh, and the changes must stay.
   */
  startDemo(): Promise<void> {
    this.#demo ??= (async () => {
      const base = 'http://benchdog.demo/api'
      const { demoFetch } = await import('../demo.ts')
      this.use(await demoFetch(base), base)
    })()
    return this.#demo
  }

  /** For tests and the guide's live demo: send requests to another handler. */
  use(fetch: Fetch, base = 'http://benchdog.test/api') {
    this.fetch = fetch
    this.base = base
  }

  /** Each request is a test waiter, so tests wait for it to finish. */
  #call<T>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<{ data: T; etag: string | null; status: number }> {
    return waitForPromise(this.#send<T>(method, path, body, headers))
  }

  async #send<T>(
    method: string,
    path: string,
    body: unknown,
    headers: Record<string, string>,
  ): Promise<{ data: T; etag: string | null; status: number }> {
    const response = await this.fetch(`${this.base}${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        'x-benchdog-source': 'dashboard',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const type = response.headers.get('content-type') ?? ''
    const data = type.includes('json') ? await response.json() : undefined
    if (!response.ok) {
      const problem = (data ?? {}) as { code?: string; title?: string }
      throw new ApiError(
        response.status,
        problem.code ?? 'ERROR',
        problem.title ?? `Request failed (${response.status})`,
      )
    }
    return { data: data as T, etag: response.headers.get('etag'), status: response.status }
  }

  async me() {
    return (await this.#call<Me>('GET', '/me')).data
  }

  // Authz (the Access pages, A8). A host with no Authz gives 404 on these routes.

  /** The dashboard permissions of the user in each environment, or null with no Authz. */
  async authzMe(): Promise<Record<string, string[]> | null> {
    try {
      return (await this.#call<{ permissions: Record<string, string[]> }>('GET', '/authz/me')).data
        .permissions
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null
      throw e
    }
  }
  async authzRoles() {
    return (await this.#call<AuthzRoles>('GET', '/authz/roles')).data
  }
  async putAuthzRole(name: string, role: AuthzRole, reason: string) {
    return (
      await this.#call<unknown>('PUT', `/authz/roles/${encodeURIComponent(name)}`, {
        ...role,
        reason,
      })
    ).status
  }
  async deleteAuthzRole(name: string, reason: string) {
    return (
      await this.#call<unknown>('DELETE', `/authz/roles/${encodeURIComponent(name)}`, { reason })
    ).status
  }
  async authzGrants(subject?: string) {
    const q = subject ? `?subject=${encodeURIComponent(subject)}` : ''
    return (await this.#call<{ grants: AuthzGrant[] }>('GET', `/authz/grants${q}`)).data.grants
  }
  async addGrant(grant: AuthzGrant, reason: string) {
    return (await this.#call<unknown>('POST', '/authz/grants', { grant, reason })).status
  }
  async revokeGrant(grant: AuthzGrant, reason: string) {
    return (await this.#call<unknown>('POST', '/authz/grants/revoke', { grant, reason })).status
  }
  async authzUsers() {
    return (await this.#call<{ users: { id: string; name?: string }[] }>('GET', '/authz/users'))
      .data.users
  }
  async effective(subject: string, tenant?: string) {
    const q = tenant ? `?tenant=${encodeURIComponent(tenant)}` : ''
    return (
      await this.#call<{ roles: string[]; permissions: string[] }>(
        'GET',
        `/authz/subjects/${encodeURIComponent(subject)}/effective${q}`,
      )
    ).data
  }
  async explain(input: {
    subject: string
    action: string
    resource: { kind: string; id?: string; tenant?: string; attributes: Record<string, unknown> }
    context: Record<string, unknown>
  }) {
    return (await this.#call<AuthzDecision>('POST', '/authz/explain', input)).data
  }
  async environments() {
    return (await this.#call<{ environments: Environment[] }>('GET', '/environments')).data
      .environments
  }
  async capabilities() {
    return (
      await this.#call<{ backend: string; capabilities: string[]; audience?: boolean }>(
        'GET',
        '/capabilities',
      )
    ).data
  }
  async audience(env: string) {
    return (await this.#call<Audience>('GET', `/audience?environment=${encodeURIComponent(env)}`))
      .data
  }
  /** Finds actors by text (`q`) or by exact ids (`ids`). A host with no lookup gives an empty list. */
  async actors(query: { q: string } | { ids: string[] }) {
    const q = new URLSearchParams('ids' in query ? { ids: query.ids.join(',') } : query)
    return (await this.#call<{ actors: ActorMatch[] }>('GET', `/actors?${q}`)).data.actors
  }
  /** Is the flag on for this actor? The API knows the actor id only. */
  async check(env: string, key: string, actor: string) {
    const q = new URLSearchParams({ environment: env, actor })
    return (
      await this.#call<{ enabled: boolean; reason: string }>(
        'GET',
        `/flags/${encodeURIComponent(key)}/check?${q}`,
      )
    ).data
  }
  async flagSet(env: string) {
    const { data, etag } = await this.#call<FlagSet>('GET', `/environments/${env}/flags`)
    return { set: data, etag }
  }
  async flag(env: string, key: string) {
    const { data, etag } = await this.#call<Flag>(
      'GET',
      `/environments/${env}/flags/${encodeURIComponent(key)}`,
    )
    return { flag: data, etag }
  }
  /** Saves a flag. In a protected environment, the result is an approval request. */
  async putFlag(env: string, flag: Flag, reason: string, etag?: string | null) {
    const {
      data,
      etag: next,
      status,
    } = await this.#call<Flag | Approval>(
      'PUT',
      `/environments/${env}/flags/${encodeURIComponent(flag.key)}`,
      { flag, reason },
      etag ? { 'if-match': etag } : {},
    )
    return status === 202
      ? { flag, etag: next, approval: data as Approval }
      : { flag: data as Flag, etag: next, approval: undefined }
  }
  async deleteFlag(env: string, key: string, reason: string) {
    await this.#call(
      'DELETE',
      `/environments/${env}/flags/${encodeURIComponent(key)}?reason=${encodeURIComponent(reason)}`,
    )
  }
  /** Saves a segment. In a protected environment, the result is an approval request. */
  async putSegment(env: string, name: string, expression: Expression, reason: string) {
    const { data, status } = await this.#call<Approval>(
      'PUT',
      `/environments/${env}/segments/${encodeURIComponent(name)}`,
      { expression, reason },
    )
    return { approval: status === 202 ? data : undefined }
  }
  async deleteSegment(env: string, name: string, reason: string) {
    const { data, status } = await this.#call<Approval>(
      'DELETE',
      `/environments/${env}/segments/${encodeURIComponent(name)}?reason=${encodeURIComponent(reason)}`,
    )
    return { approval: status === 202 ? data : undefined }
  }
  async kill(env: string, key: string, reason: string, allEnvironments = false) {
    return (
      await this.#call<Flag>('POST', `/environments/${env}/flags/${encodeURIComponent(key)}/kill`, {
        reason,
        allEnvironments,
      })
    ).data
  }
  async promote(env: string, key: string, to: string, reason: string) {
    return (
      await this.#call<Flag>(
        'POST',
        `/environments/${env}/flags/${encodeURIComponent(key)}/promote`,
        { to, reason },
      )
    ).data
  }
  async audit(env: string, query: { flag?: string; limit?: number; before?: number } = {}) {
    const q = new URLSearchParams(
      Object.entries(query)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, String(v)]),
    )
    return (
      await this.#call<{ entries: AuditEntry[]; next: number | null }>(
        'GET',
        `/environments/${env}/audit${q.size ? `?${q}` : ''}`,
      )
    ).data
  }
  async approvals(env: string) {
    return (await this.#call<{ approvals: Approval[] }>('GET', `/environments/${env}/approvals`))
      .data.approvals
  }
  async decide(env: string, id: string, decision: 'approve' | 'reject', reason: string) {
    return (
      await this.#call<Approval>('POST', `/environments/${env}/approvals/${id}/${decision}`, {
        reason,
      })
    ).data
  }
  async usage(env: string) {
    return (
      await this.#call<{ flags: Record<string, FlagUsage> }>('GET', `/environments/${env}/usage`)
    ).data.flags
  }
  /** The code references, or `null` when the host has none (`404`). */
  async references(): Promise<References | null> {
    try {
      return (await this.#call<References>('GET', '/references')).data
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null
      throw e
    }
  }
  async verify(env: string) {
    return (await this.#call<ChainResult>('GET', `/environments/${env}/audit/verify`)).data
  }
}

declare module '@ember/service' {
  interface Registry {
    api: ApiService
  }
}
