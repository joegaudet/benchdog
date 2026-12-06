import { authorize, deniedBody } from '@benchdog-ts/authz'
import type { AuthzHostOptions, Principal, QueryPlan, Resource } from '@benchdog-ts/authz'

/**
 * Benchdog Authz for Remix and React Router loaders and actions. The helpers throw a `Response`
 * (401 or 403), which the framework sends:
 *
 * ```ts
 * const { requireCan } = remixAuthz({ authz, principal: request => identity.principalFrom(...) })
 * export async function loader({ request, params }) {
 *   const principal = await requireCan(request, 'read', invoice(params.id))
 * }
 * ```
 */
export function remixAuthz(options: AuthzHostOptions<Request>) {
  const deny = (outcome: Parameters<typeof deniedBody>[0]) =>
    Response.json(deniedBody(outcome), { status: outcome.status })

  return {
    /** The principal, or a thrown 401 `Response`. */
    async requirePrincipal(request: Request): Promise<Principal> {
      const principal = await options.principal(request)
      if (!principal) throw deny({ status: 401 })
      return principal
    },

    /** Checks `action` on the resource. Returns the principal, or throws a 401 or 403 `Response`. */
    async requireCan(request: Request, action: string, resource: Resource): Promise<Principal> {
      const outcome = await authorize(
        options.authz,
        await options.principal(request),
        action,
        resource,
        options.context?.(request) ?? {},
      )
      if (outcome.status !== 200) throw deny(outcome)
      return outcome.principal
    },

    /** The plan of the resources of `kind` that the principal can `action`. */
    scope(
      request: Request,
      principal: Principal,
      action: string,
      kind: string,
    ): Promise<QueryPlan> {
      return options.authz.scope(principal, action, kind, options.context?.(request) ?? {})
    },
  }
}
