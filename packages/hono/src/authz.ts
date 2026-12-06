import { authorize, deniedBody } from '@benchdog-ts/authz'
import type { AuthzHostOptions, Decision, Principal, QueryPlan, Resource } from '@benchdog-ts/authz'
import type { Context, MiddlewareHandler } from 'hono'

interface AuthzState {
  options: AuthzHostOptions<Context>
  principal: Principal | null
  decision?: Decision
}

const states = new WeakMap<Request, AuthzState>()

const stateOf = (c: Context): AuthzState => {
  const state = states.get(c.req.raw)
  if (!state) throw new Error('Benchdog Authz: add the authz() middleware before this route.')
  return state
}

/** Hono middleware: reads the principal of each request. It does not reject a request. */
export function authz(options: AuthzHostOptions<Context>): MiddlewareHandler {
  return async (c, next) => {
    states.set(c.req.raw, { options, principal: await options.principal(c) })
    await next()
  }
}

export const principalOf = (c: Context): Principal | null => stateOf(c).principal

export const decisionOf = (c: Context): Decision | undefined => stateOf(c).decision

const deny = (c: Context, outcome: Parameters<typeof deniedBody>[0]) =>
  c.json(deniedBody(outcome), outcome.status)

/** Rejects a request with no principal (401). */
export function requirePrincipal(): MiddlewareHandler {
  return async (c, next) => {
    if (!principalOf(c)) return deny(c, { status: 401 })
    await next()
  }
}

/** Checks `action` on the resource: 401, 403, or on to the handler. */
export function can(
  action: string,
  resource: (c: Context) => Resource | Promise<Resource>,
): MiddlewareHandler {
  return async (c, next) => {
    const state = stateOf(c)
    const outcome = await authorize(
      state.options.authz,
      state.principal,
      action,
      await resource(c),
      state.options.context?.(c) ?? {},
    )
    if (outcome.status !== 200) return deny(c, outcome)
    state.decision = outcome.decision
    await next()
  }
}

/** The plan of the resources of `kind` that the principal can `action`. */
export function scope(c: Context, action: string, kind: string): Promise<QueryPlan> {
  const state = stateOf(c)
  if (!state.principal) return Promise.resolve('never')
  return state.options.authz.scope(state.principal, action, kind, state.options.context?.(c) ?? {})
}
