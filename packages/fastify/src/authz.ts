import { authorize, deniedBody } from '@benchdog-ts/authz'
import type { AuthzHostOptions, Decision, Principal, QueryPlan, Resource } from '@benchdog-ts/authz'
import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  preHandlerAsyncHookHandler,
} from 'fastify'

interface AuthzState {
  options: AuthzHostOptions<FastifyRequest>
  principal: Principal | null
  decision?: Decision
}

const states = new WeakMap<FastifyRequest, AuthzState>()

const stateOf = (request: FastifyRequest): AuthzState => {
  const state = states.get(request)
  if (!state) throw new Error('Benchdog Authz: register authz() on this Fastify instance first.')
  return state
}

/**
 * Adds an `onRequest` hook that reads the principal of each request. Call it on the instance
 * (or in an encapsulated plugin) before the routes. It does not reject a request.
 */
export function authz(app: FastifyInstance, options: AuthzHostOptions<FastifyRequest>): void {
  app.addHook('onRequest', async request => {
    states.set(request, { options, principal: await options.principal(request) })
  })
}

export const principalOf = (request: FastifyRequest): Principal | null => stateOf(request).principal

export const decisionOf = (request: FastifyRequest): Decision | undefined =>
  stateOf(request).decision

const deny = (reply: FastifyReply, outcome: Parameters<typeof deniedBody>[0]) =>
  reply.code(outcome.status).send(deniedBody(outcome))

/** A `preHandler` that rejects a request with no principal (401). */
export function requirePrincipal(): preHandlerAsyncHookHandler {
  return async (request, reply) => {
    if (!principalOf(request)) return deny(reply, { status: 401 })
  }
}

/** A `preHandler` that checks `action` on the resource: 401, 403, or on to the handler. */
export function can(
  action: string,
  resource: (request: FastifyRequest) => Resource | Promise<Resource>,
): preHandlerAsyncHookHandler {
  return async (request, reply) => {
    const state = stateOf(request)
    const outcome = await authorize(
      state.options.authz,
      state.principal,
      action,
      await resource(request),
      state.options.context?.(request) ?? {},
    )
    if (outcome.status !== 200) return deny(reply, outcome)
    state.decision = outcome.decision
  }
}

/** The plan of the resources of `kind` that the principal can `action`. */
export function scope(request: FastifyRequest, action: string, kind: string): Promise<QueryPlan> {
  const state = stateOf(request)
  if (!state.principal) return Promise.resolve('never')
  return state.options.authz.scope(
    state.principal,
    action,
    kind,
    state.options.context?.(request) ?? {},
  )
}
