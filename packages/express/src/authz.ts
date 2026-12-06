import { authorize, deniedBody } from '@benchdog-ts/authz'
import type {
  AuthzHostOptions,
  Context,
  Decision,
  Principal,
  QueryPlan,
  Resource,
} from '@benchdog-ts/authz'
import type { NextFunction, Request, RequestHandler, Response } from 'express'

interface AuthzState {
  options: AuthzHostOptions<Request>
  principal: Principal | null
  decision?: Decision
}

const STATE = Symbol.for('benchdog.authz')
type WithState = Request & { [STATE]?: AuthzState }

const stateOf = (req: Request): AuthzState => {
  const state = (req as WithState)[STATE]
  if (!state) throw new Error('Benchdog Authz: add the authz() middleware before this route.')
  return state
}

/**
 * Express middleware: reads the principal of each request and keeps it on the request. It does
 * not reject a request. Use `requirePrincipal()` or `can()` on a route for that.
 *
 * ```ts
 * app.use(authz({ authz, principal: req => identity.principalFrom({ token: bearerToken(req.get('authorization')) ?? '' }) }))
 * app.get('/invoices/:id', can('read', req => invoiceResource(req.params.id)), handler)
 * ```
 */
export function authz(options: AuthzHostOptions<Request>): RequestHandler {
  return (req, _res, next) => {
    Promise.resolve(options.principal(req))
      .then(principal => {
        ;(req as WithState)[STATE] = { options, principal }
        next()
      })
      .catch(next)
  }
}

/** The principal of the request, or null. */
export const principalOf = (req: Request): Principal | null => stateOf(req).principal

/** The decision of the `can()` check of this route, if there is one. */
export const decisionOf = (req: Request): Decision | undefined => stateOf(req).decision

const deny = (res: Response, outcome: Parameters<typeof deniedBody>[0]) =>
  res.status(outcome.status).json(deniedBody(outcome))

/** Rejects a request with no principal (401). */
export function requirePrincipal(): RequestHandler {
  return (req, res, next) => (principalOf(req) ? next() : deny(res, { status: 401 }))
}

/**
 * Checks `action` on the resource of the request: 401 with no principal, 403 when the decision
 * does not allow (also when the check fails).
 */
export function can(
  action: string,
  resource: (req: Request) => Resource | Promise<Resource>,
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const state = stateOf(req)
    ;(async () => {
      const context: Context = state.options.context?.(req) ?? {}
      const outcome = await authorize(
        state.options.authz,
        state.principal,
        action,
        await resource(req),
        context,
      )
      if (outcome.status !== 200) return deny(res, outcome)
      state.decision = outcome.decision
      next()
    })().catch(next)
  }
}

/** The plan of the resources of `kind` that the principal can `action` (for a list route). */
export function scope(req: Request, action: string, kind: string): Promise<QueryPlan> {
  const state = stateOf(req)
  if (!state.principal) return Promise.resolve('never')
  return state.options.authz.scope(
    state.principal,
    action,
    kind,
    state.options.context?.(req) ?? {},
  )
}
