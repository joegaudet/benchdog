import type { AdminApiOptions } from '@benchdog-ts/admin-api'
import { benchdog } from '@benchdog-ts/express'

/** The part of a Nest application (Express platform) that Benchdog uses. */
interface NestExpressLike {
  use(path: string, handler: ReturnType<typeof benchdog>): unknown
}

/**
 * Mounts the Benchdog admin API on a Nest app on the Express platform. Call it before
 * `app.listen()`:
 *
 * ```ts
 * const app = await NestFactory.create<NestExpressApplication>(AppModule)
 * useBenchdog(app, '/benchdog/api', { store, environments, authenticate, roleFor })
 * ```
 */
export function useBenchdog(
  app: NestExpressLike,
  path: string,
  options: Omit<AdminApiOptions, 'basePath'>,
): void {
  app.use(path, benchdog(options))
}

export type { AdminApiOptions, EnvironmentConfig, Role, User } from '@benchdog-ts/admin-api'
