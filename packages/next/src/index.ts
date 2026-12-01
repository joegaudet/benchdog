import { createAdminApi } from '@benchdog-ts/admin-api'
import type { AdminApiOptions } from '@benchdog-ts/admin-api'

type Handler = (request: Request) => Promise<Response>

/**
 * Route handlers for the Benchdog admin API in the Next.js App Router. In
 * `app/benchdog/api/[...path]/route.ts`:
 *
 * ```ts
 * export const { GET, POST, PUT, DELETE } = benchdog({ store, environments, authenticate, roleFor, basePath: '/benchdog/api' })
 * export const dynamic = 'force-dynamic'
 * ```
 */
export function benchdog(options: AdminApiOptions): {
  GET: Handler
  POST: Handler
  PUT: Handler
  DELETE: Handler
} {
  const handler = createAdminApi(options)
  return { GET: handler, POST: handler, PUT: handler, DELETE: handler }
}

export type { AdminApiOptions, EnvironmentConfig, Role, User } from '@benchdog-ts/admin-api'
