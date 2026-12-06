import type RouteInfo from '@ember/routing/route-info'

type Params = Record<string, unknown>

/**
 * One check that a route needs. The guard asks the decisions of the server (the `authz`
 * service) for it. The server still enforces each request (decision 5).
 */
export interface RouteCheck {
  action: string
  kind: string
  /** The resource id: the name of a route param, or a function of the params and query params. */
  id?: string | ((params: Params, queryParams: Params) => string | undefined)
  /** The resource id from the model. The guard checks it after the model loads. */
  idFromModel?: (model: unknown) => string | undefined
  /**
   * The tenant of the route: the name of a route param, or a function. The tenant of the
   * principal must be the same.
   */
  tenant?: string | ((params: Params, queryParams: Params) => string | undefined)
  /** The guard checks only when this gives true. For example, for one query param. */
  when?: (params: Params, queryParams: Params) => boolean
}

/** What a route needs: one check or more. */
export type RouteRequirement = RouteCheck | RouteCheck[]

/** The key of the requirement in the route info metadata (`buildRouteInfoMetadata`). */
export const AUTHZ_METADATA = 'benchdogAuthz'

const list = (r: RouteRequirement | undefined): RouteCheck[] =>
  r === undefined ? [] : Array.isArray(r) ? r : [r]

interface RouteClass {
  prototype: { buildRouteInfoMetadata?: () => unknown }
}

/**
 * Declares what a route needs, on the route class. It works in engines too, because the guard
 * reads it from the route info metadata.
 *
 * ```ts
 * @requires({ action: 'read', kind: 'invoice', id: 'invoice_id' })
 * export default class InvoiceRoute extends Route {}
 * ```
 *
 * With no decorator syntax: `requires(check)(InvoiceRoute)`.
 */
export function requires(requirement: RouteRequirement) {
  return <T extends RouteClass>(Class: T): T => {
    const own = Class.prototype.buildRouteInfoMetadata
    Class.prototype.buildRouteInfoMetadata = function (this: unknown) {
      const base = own?.call(this)
      return {
        ...(typeof base === 'object' && base !== null ? base : {}),
        [AUTHZ_METADATA]: list(requirement),
      }
    }
    return Class
  }
}

/** A route of a transition, with the parts that the guard reads. */
export interface GuardedRoute {
  name: string
  params: Params
  queryParams: Params
  metadata: unknown
  /** The model, when it is loaded. */
  model?: unknown
}

/** The routes of a transition target, from the top route to the leaf route. */
export function routesOf(leaf: RouteInfo | null | undefined): GuardedRoute[] {
  const out: GuardedRoute[] = []
  for (let r: RouteInfo | null | undefined = leaf; r; r = r.parent)
    out.unshift({
      name: r.name,
      params: r.params as Params,
      queryParams: r.queryParams as Params,
      metadata: r.metadata,
      ...('attributes' in r ? { model: (r as { attributes: unknown }).attributes } : {}),
    })
  return out
}

/** The checks of a route: from its metadata and from the routes that the host declared. */
export function checksOf(
  route: GuardedRoute,
  declared: Readonly<Record<string, RouteRequirement>>,
): RouteCheck[] {
  const meta = route.metadata
  const fromMeta =
    typeof meta === 'object' && meta !== null && AUTHZ_METADATA in meta
      ? list((meta as Record<string, RouteRequirement>)[AUTHZ_METADATA])
      : []
  return [...fromMeta, ...list(declared[route.name])]
}

const valueOf = (
  spec: string | ((params: Params, queryParams: Params) => string | undefined) | undefined,
  route: GuardedRoute,
): string | undefined => {
  if (spec === undefined) return undefined
  if (typeof spec === 'function') return spec(route.params, route.queryParams)
  const v = route.params[spec]
  return v === undefined || v === null ? undefined : String(v)
}

/** The questions that the guard asks the decisions for one check of a route. */
export interface Question {
  action: string
  kind: string
  id?: string
  tenant?: string
}

/**
 * The questions for the routes. With `withModels: false`, checks that need the model are not
 * in the list. With `withModels: true`, only they are.
 */
export function questionsFor(
  routes: GuardedRoute[],
  declared: Readonly<Record<string, RouteRequirement>>,
  withModels: boolean,
): Question[] {
  const out: Question[] = []
  for (const route of routes)
    for (const check of checksOf(route, declared)) {
      if (Boolean(check.idFromModel) !== withModels) continue
      if (check.when && !check.when(route.params, route.queryParams)) continue
      const id = check.idFromModel ? check.idFromModel(route.model) : valueOf(check.id, route)
      const tenant = valueOf(check.tenant, route)
      out.push({
        action: check.action,
        kind: check.kind,
        ...(id === undefined ? {} : { id }),
        ...(tenant === undefined ? {} : { tenant }),
      })
    }
  return out
}
