# Ember router and session

`@benchdog-ts/ember/authz` makes Ember a full Authz front end: a session bridge to your auth
library, one guard on the router, a `canVisit` helper and a data layer. The Ember checks control
only the UI. The server checks each request again.

## Connect the session

A session bridge gives the token and the sign-in state of your auth library to the `authz`
service. The service gets new decisions from your server each time the session changes: sign
in, sign out, or an org switch.

```ts
// app/instance-initializers/authz.ts
import { clerkBridge, decisionsEndpoint } from '@benchdog-ts/ember/authz'

export function initialize(owner) {
  const authz = owner.lookup('service:authz')
  authz.setupRouter({ signInRoute: 'sign-in', forbiddenRoute: 'forbidden' })
  void authz.connect({
    bridge: clerkBridge(window.Clerk),
    load: decisionsEndpoint('/api/decisions'),
  })
}

export default { initialize }
```

Use an instance initializer, so that the guard sees the first transition. The bridges are
`simpleAuthBridge` (ember-simple-auth, with its OAuth2 and OIDC authenticators), `auth0Bridge`,
`oidcClientBridge`, `clerkBridge`, `supabaseBridge` and `firebaseBridge`. On the server, the
decisions route gives `decisionsFor(authz, principal, checks)`.

## Declare what a route needs

```ts
import Route from '@ember/routing/route'
import { requires } from '@benchdog-ts/ember/authz'

@requires({ action: 'read', kind: 'invoice', id: 'invoice_id' })
export default class InvoiceRoute extends Route {}
```

- `id` is a route param name, or a function of the params and the query params.
- `idFromModel` gives the id from the model. The guard checks it after the model loads.
- `tenant` is a param name or a function. The tenant of the principal must be the same.
- `when` makes the check apply only when it gives true, for example for one query param.

The guard reads the requirement from the route info metadata, so it works for nested routes,
for transitions that change only query params, and in engines. You can also declare routes by
their full names: `setupRouter({ routes: { 'billing.index': { action: 'read', kind: 'billing' } } })`.

## Sign-in and retry

When no one is signed in, the guard goes to the sign-in route and starts the sign-in flow of the
bridge. It keeps the target transition. After the sign-in, it retries the transition. When the
decisions do not allow a route, the guard goes to the forbidden route. `onDenied(denial)` sees
each denial. Return `false` to stay on the current route.

## Links and menus

```gts
import { LinkTo } from '@ember/routing'
import { canVisit } from '@benchdog-ts/ember/authz'

<template>
  {{#if (canVisit "invoices.show" @invoice)}}
    <LinkTo @route="invoices.show" @model={{@invoice}}>Open</LinkTo>
  {{/if}}
</template>
```

## Data

`authzFetch(authz)` is a `fetch` that adds the token. `authzRequestHandler(authz)` does the same
for WarpDrive and ember-data: put it before the `Fetch` handler. A 401 starts the sign-in flow. A
403 goes to the forbidden route, or to `onDenied`.

## Tests

```ts
import { visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { setupAuthz, signInAs } from '@benchdog-ts/ember/authz/test-support'
import { AppNav, InvoicePage, SignInPage } from '../harnesses' // the harnesses of your app

module('Acceptance | invoices', function (hooks) {
  setupApplicationTest(hooks)
  setupAuthz(hooks)

  test('signs in and goes on to the invoice', async function () {
    await visit('/invoices/i1')
    await new SignInPage(ember()).should.not.be.absent()
    await signInAs({ id: 'val', kind: 'user', roles: ['viewer'] }, { 'read:invoice': true })
    await new InvoicePage(ember()).title().should.equal('Invoice i1')
    await new AppNav(ember()).linkTexts().should.eql(['Invoice i1'])
  })
})
```

`setupAuthz` connects a fake session bridge with no network, and keeps the router guard of the
app. The Jig stories of the test app use the same harnesses in their `play` functions.
