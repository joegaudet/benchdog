import { authorize, deniedBody } from '@benchdog-ts/authz'
import type { AuthzHostOptions, Principal, QueryPlan, Resource } from '@benchdog-ts/authz'
import { HttpException, SetMetadata } from '@nestjs/common'
import type { CanActivate, CustomDecorator, ExecutionContext } from '@nestjs/common'
import type { Reflector } from '@nestjs/core'

/** The request that the guard sees (Express or Fastify platform). */
export interface NestRequest {
  headers: Record<string, string | string[] | undefined>
  params?: Record<string, string>
  query?: Record<string, unknown>
  body?: unknown
}

const CAN = 'benchdog:authz:can'
const AUTHENTICATED = 'benchdog:authz:authenticated'
const principals = new WeakMap<object, Principal | null>()

interface CanMetadata {
  action: string
  resource: (request: NestRequest) => Resource | Promise<Resource>
}

/** `@Can('read', req => invoice(req.params.id))`: the guard checks this on the handler. */
export const Can = (action: string, resource: CanMetadata['resource']): CustomDecorator =>
  SetMetadata(CAN, { action, resource } satisfies CanMetadata)

/** `@Authenticated()`: the guard rejects a request with no principal (401). */
export const Authenticated = (): CustomDecorator => SetMetadata(AUTHENTICATED, true)

/** The principal that the guard put on the request. */
export const principalOf = (request: object): Principal | null => principals.get(request) ?? null

/**
 * The Benchdog Authz guard. Use it as a global guard:
 *
 * ```ts
 * app.useGlobalGuards(new AuthzGuard(app.get(Reflector), { authz, principal: req => ... }))
 * ```
 *
 * It reads the principal of each request. On a handler with `@Can()` or `@Authenticated()`, it
 * answers 401 or 403 with the same body as the other Benchdog host adapters.
 */
export class AuthzGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly options: AuthzHostOptions<NestRequest>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<NestRequest>()
    const principal = await this.options.principal(request)
    principals.set(request, principal)
    const targets = [context.getHandler(), context.getClass()]
    const check = this.reflector.getAllAndOverride<CanMetadata | undefined>(CAN, targets)
    if (!check) {
      if (
        this.reflector.getAllAndOverride<boolean | undefined>(AUTHENTICATED, targets) &&
        !principal
      )
        throw new HttpException(deniedBody({ status: 401 }), 401)
      return true
    }
    const outcome = await authorize(
      this.options.authz,
      principal,
      check.action,
      await check.resource(request),
      this.options.context?.(request) ?? {},
    )
    if (outcome.status !== 200) throw new HttpException(deniedBody(outcome), outcome.status)
    return true
  }

  /** The plan of the resources of `kind` that the principal of the request can `action`. */
  scope(request: NestRequest, action: string, kind: string): Promise<QueryPlan> {
    const principal = principalOf(request)
    if (!principal) return Promise.resolve('never')
    return this.options.authz.scope(principal, action, kind, this.options.context?.(request) ?? {})
  }
}
