import { authorize, deniedBody } from '@benchdog-ts/authz'
import type { AuthzHostOptions, Principal, QueryPlan, Resource } from '@benchdog-ts/authz'

/** The error of `requireCan` and `requirePrincipal` in a server action or a server component. */
export class AuthzError extends Error {
  override name = 'AuthzError'
  constructor(
    readonly status: 401 | 403,
    readonly body: Record<string, string>,
  ) {
    super(body.error)
  }
}

type RouteHandler<Ctx> = (request: Request, ctx: Ctx) => Response | Promise<Response>
type AuthzRouteHandler<Ctx> = (
  request: Request,
  ctx: Ctx & { principal: Principal },
) => Response | Promise<Response>

/**
 * Benchdog Authz for the Next.js App Router. `options.principal` gets the `Request` of a route
 * handler. In a server action, read the principal with your auth library and call `requireCan`.
 *
 * ```ts
 * const { can } = nextAuthz({ authz, principal: req => identity.principalFrom(...) })
 * export const GET = can('read', (req, { params }) => invoice(params.id), async (req, { principal }) => ...)
 * ```
 */
export function nextAuthz(options: AuthzHostOptions<Request>) {
  const deny = (outcome: Parameters<typeof deniedBody>[0]) =>
    Response.json(deniedBody(outcome), { status: outcome.status })

  return {
    /** A route handler that checks `action` on the resource first: 401, 403 or the handler. */
    can<Ctx>(
      action: string,
      resource: (request: Request, ctx: Ctx) => Resource | Promise<Resource>,
      handler: AuthzRouteHandler<Ctx>,
    ): RouteHandler<Ctx> {
      return async (request, ctx) => {
        const outcome = await authorize(
          options.authz,
          await options.principal(request),
          action,
          await resource(request, ctx),
          options.context?.(request) ?? {},
        )
        if (outcome.status !== 200) return deny(outcome)
        return handler(request, { ...ctx, principal: outcome.principal })
      }
    },

    /** A route handler that needs a principal (401 with none). */
    authenticated<Ctx>(handler: AuthzRouteHandler<Ctx>): RouteHandler<Ctx> {
      return async (request, ctx) => {
        const principal = await options.principal(request)
        if (!principal) return deny({ status: 401 })
        return handler(request, { ...ctx, principal })
      }
    },

    /** The plan of the resources of `kind` that the principal can `action`. */
    scope(
      principal: Principal,
      action: string,
      kind: string,
      request?: Request,
    ): Promise<QueryPlan> {
      return options.authz.scope(
        principal,
        action,
        kind,
        request ? (options.context?.(request) ?? {}) : {},
      )
    },

    /** For a server action: throws `AuthzError` (401 or 403) when the check does not allow. */
    async requireCan(
      principal: Principal | null,
      action: string,
      resource: Resource,
    ): Promise<Principal> {
      const outcome = await authorize(options.authz, principal, action, resource)
      if (outcome.status !== 200) throw new AuthzError(outcome.status, deniedBody(outcome))
      return outcome.principal
    },
  }
}
