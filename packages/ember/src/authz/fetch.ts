import type { DecisionsPayload } from '@benchdog-ts/authz'

/** The part of the `authz` service that the data layer uses. */
export interface AuthzSessionLike {
  token(): Promise<string | null>
  unauthorized(url?: string): Promise<void>
  forbidden(url?: string): void
}

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

/**
 * A `fetch` that adds the token of the session (`authorization: Bearer ...`). A 401 starts the
 * sign-in flow. A 403 goes to the forbidden route, or to `onDenied`. It gives the response back
 * in all cases.
 */
export function authzFetch(authz: AuthzSessionLike, fetchFn: Fetch = globalThis.fetch): Fetch {
  return async (input, init = {}) => {
    const token = await authz.token()
    const headers = new Headers(
      init.headers ?? (input instanceof Request ? input.headers : undefined),
    )
    if (token && !headers.has('authorization')) headers.set('authorization', `Bearer ${token}`)
    const response = await fetchFn(input, { ...init, headers })
    if (response.status === 401) await authz.unauthorized(urlOf(input))
    if (response.status === 403) authz.forbidden(urlOf(input))
    return response
  }
}

/** The parts of a WarpDrive (ember-data) request context that the handler reads. */
interface RequestContextLike {
  request: { url?: string; headers?: Headers }
}
type Next = (request: RequestContextLike['request']) => Promise<unknown>

const statusOf = (error: unknown): number | undefined => {
  if (typeof error !== 'object' || error === null) return undefined
  const e = error as { status?: unknown; response?: { status?: unknown } }
  const s = e.response?.status ?? e.status
  return typeof s === 'number' ? s : undefined
}

/**
 * A WarpDrive / ember-data request handler: put it before the `Fetch` handler.
 *
 * ```ts
 * manager.use([authzRequestHandler(authz), Fetch])
 * ```
 *
 * It adds the token. A 401 starts the sign-in flow, and a 403 goes to the forbidden route. The
 * error goes on to the caller.
 */
export function authzRequestHandler(authz: AuthzSessionLike) {
  return {
    async request<T>(context: RequestContextLike, next: Next): Promise<T> {
      const token = await authz.token()
      const headers = new Headers(context.request.headers)
      if (token && !headers.has('authorization')) headers.set('authorization', `Bearer ${token}`)
      try {
        return (await next({ ...context.request, headers })) as T
      } catch (error) {
        const status = statusOf(error)
        if (status === 401) await authz.unauthorized(context.request.url)
        if (status === 403) authz.forbidden(context.request.url)
        throw error
      }
    },
  }
}

/**
 * The `load` function of `authz.connect` for a host route that gives a `DecisionsPayload`
 * (for example with `decisionsFor` of `@benchdog-ts/authz`).
 */
export function decisionsEndpoint(
  url: string,
  fetchFn: Fetch = globalThis.fetch,
): (token: string) => Promise<DecisionsPayload> {
  return async token => {
    const response = await fetchFn(url, { headers: { authorization: `Bearer ${token}` } })
    if (response.status === 401) return { principal: null, decisions: {} }
    if (!response.ok) throw new Error(`Authz: ${url} gave ${response.status}`)
    return (await response.json()) as DecisionsPayload
  }
}
