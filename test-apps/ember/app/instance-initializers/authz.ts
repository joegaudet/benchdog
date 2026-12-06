import type ApplicationInstance from '@ember/application/instance'
import type AuthzService from '@benchdog-ts/ember/services/authz'

// The router guard of Benchdog Authz. An instance initializer runs before the first
// transition, so the guard sees it.
export function initialize(owner: ApplicationInstance): void {
  ;(owner.lookup('service:authz') as AuthzService).setupRouter({
    signInRoute: 'sign-in',
    forbiddenRoute: 'forbidden',
    // A route that the host declares by name, as for the routes of an engine.
    routes: { billing: { action: 'read', kind: 'billing' } },
  })
}

export default { initialize }
