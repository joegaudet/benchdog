import { createAdminApi } from '@benchdog-ts/admin-api'
import type { AdminApiOptions } from '@benchdog-ts/admin-api'

type RouteFunction = (args: { request: Request }) => Promise<Response>

/**
 * A loader and an action for the Benchdog admin API, for Remix and React Router. In a splat route
 * such as `app/routes/benchdog.api.$.ts`:
 *
 * ```ts
 * export const { loader, action } = benchdog({ store, environments, authenticate, roleFor, basePath: '/benchdog/api' })
 * ```
 */
export function benchdog(options: AdminApiOptions): {
  loader: RouteFunction
  action: RouteFunction
} {
  const handler = createAdminApi(options)
  const route: RouteFunction = ({ request }) => handler(request)
  return { loader: route, action: route }
}

export type { AdminApiOptions, EnvironmentConfig, Role, User } from '@benchdog-ts/admin-api'
