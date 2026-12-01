import { createAdminApi } from '@benchdog-ts/admin-api'
import type { AdminApiOptions } from '@benchdog-ts/admin-api'

/** The part of a Hono context that Benchdog reads. */
interface HonoContext {
  req: { raw: Request }
}

/**
 * A Hono handler for the Benchdog admin API. Mount it on a wildcard path, and pass the same path
 * as `basePath`:
 *
 * ```ts
 * app.all('/benchdog/api/*', benchdog({ store, environments, authenticate, roleFor, basePath: '/benchdog/api' }))
 * ```
 *
 * It runs on Node, Bun, Deno, Cloudflare Workers and Vercel Edge.
 */
export function benchdog(options: AdminApiOptions): (c: HonoContext) => Promise<Response> {
  const handler = createAdminApi(options)
  return c => handler(c.req.raw)
}

export type { AdminApiOptions, EnvironmentConfig, Role, User } from '@benchdog-ts/admin-api'
