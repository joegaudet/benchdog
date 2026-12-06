import { getOwner } from '@ember/owner'
import type RouterService from '@ember/routing/router-service'

import type AuthzService from './services/authz.ts'

export { default as AuthzService, readDecisions, DECISIONS_ELEMENT_ID } from './services/authz.ts'
export type { AuthzConnectOptions, AuthzDenial, AuthzRouterOptions } from './services/authz.ts'
export { default as can } from './helpers/can.ts'
export { default as canVisit } from './helpers/can-visit.ts'
export { requires, AUTHZ_METADATA } from './authz/router.ts'
export type { RouteCheck, RouteRequirement } from './authz/router.ts'
export * from './authz/bridges.ts'
export { authzFetch, authzRequestHandler, decisionsEndpoint } from './authz/fetch.ts'
export type { AuthzSessionLike } from './authz/fetch.ts'
export { default as Can } from './components/can.gts'
export { default as MemberList } from './components/member-list.gts'

/**
 * A basic route guard: sends the user to another route when the decision of the server does
 * not allow it. Call it in `beforeModel`. The router guard (`authz.setupRouter` and
 * `requires`) does more: one guard for all routes, sign-in and retry.
 */
export function requireCan(
  context: object,
  check: { action: string; kind: string; id?: string },
  redirectTo: string,
): boolean {
  const owner = getOwner(context)
  if (!owner) throw new Error('requireCan needs an object that has an owner, such as a route')
  const authz = owner.lookup('service:authz') as AuthzService
  if (authz.can(check.action, check.kind, check.id)) return true
  ;(owner.lookup('service:router') as RouterService).transitionTo(redirectTo)
  return false
}
