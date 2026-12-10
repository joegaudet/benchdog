# @benchdog-ts/ember

[Benchdog](https://ember-workbench.dev/benchdog/) feature flags in Ember 5.12+ (Embroider + Vite, `.gts`).

```gts
import { Flag, enabled, flagValue } from '@benchdog-ts/ember'

<template>
  <Flag @key="new-checkout">
    <:default><NewCheckout /></:default>
    <:off><OldCheckout /></:off>
  </Flag>

  {{#if (enabled "dark-mode")}}...{{/if}}
  <p class={{flagValue "theme" "classic"}}>...</p>
</template>
```

- The `benchdog` service reads `ENV.benchdog` from `config/environment.js` (the options of
  `@benchdog-ts/client`) and the payload in the page. Templates render again when a value changes.
- `requireFlag(this, 'new-checkout', 'index')` in a route's `beforeModel` redirects when a flag
  is off.
- `<BenchdogToolbar />` (from `@benchdog-ts/ember/toolbar`) lists the flags and switches boolean
  flags with local overrides. Render it only in development. It uses Joinery
  (`@ember-joinery/ember`), an optional peer dependency: install it to use the toolbar.
- Types: add your declarations to `BenchdogRegistry`:

```ts
declare module '@benchdog-ts/ember' {
  interface BenchdogRegistry {
    flags: typeof flags
  }
}
```

## Tests

```gts
import { ember } from '@harnessed-ts/ember'
import { BenchdogToolbar } from '@benchdog-ts/ember/toolbar'
import { ToolbarHarness, setFlag, setupBenchdog } from '@benchdog-ts/ember/test-support'

setupBenchdog(hooks, { 'new-checkout': true })

// in a test:
setFlag('new-checkout', false)
await render(<template><BenchdogToolbar /></template>)
const toolbar = new ToolbarHarness(ember())
await toolbar.flag('new-checkout').isOn().should.be.false()
```

`ToolbarHarness` and `ToolbarFlagHarness` are [Harnessed](https://ember-workbench.dev/harnessed/guide/)
harnesses. The `.should` checks come from `@harnessed-ts/should/register`. The
[testing guide](https://ember-workbench.dev/benchdog/guide/operations/testing) shows a page harness and
an acceptance test.

## Authz

`@benchdog-ts/ember/authz` shows or hides UI from the decisions of Benchdog Authz. The server
makes the decisions with the page (`decisionsFor(authz, principal, checks)` in
`@benchdog-ts/authz`), and the front end only reads them: it never enforces. The server checks
each request again. A missing decision is no. It needs `@benchdog-ts/authz` (an optional peer
dependency).

Register the service in `app/services/authz.ts`:
`export { default } from '@benchdog-ts/ember/services/authz'`. It reads the decisions from
`<script type="application/json" id="benchdog-authz">` in the page.

```gts
import { Can, can } from '@benchdog-ts/ember/authz'

<template>
  {{#if (can "void" "invoice" @invoice.id)}}<button>Void</button>{{/if}}
  <Can @action="read" @kind="report"><:default>…</:default><:else>…</:else></Can>
</template>
```

`requireCan(route, { action, kind, id }, 'index')` in `beforeModel` is a basic route guard.

### Session bridges

A bridge gives the token and the sign-in state of your auth library to the `authz` service. The
service gets new decisions from your server each time the session changes (sign in, sign out,
org switch). Benchdog has no login of its own.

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

| Library                                            | Bridge                                    |
| -------------------------------------------------- | ----------------------------------------- |
| ember-simple-auth (OAuth2 and OIDC authenticators) | `simpleAuthBridge(session, { tokenOf? })` |
| `@auth0/auth0-spa-js`                              | `auth0Bridge(client)`, then `changed()`   |
| `oidc-client-ts`                                   | `oidcClientBridge(userManager)`           |
| `@clerk/clerk-js`                                  | `clerkBridge(clerk)`                      |
| Supabase web SDK                                   | `supabaseBridge(supabase, { signIn? })`   |
| Firebase web SDK                                   | `firebaseBridge(getAuth(), { signIn? })`  |

The bridges call only the methods that they use, so this package does not depend on the
libraries. `decisionsEndpoint(url)` gets a `DecisionsPayload` from a host route (make it with
`decisionsFor` of `@benchdog-ts/authz`).

### Router guard

`authz.setupRouter` adds one guard to the router service (`routeWillChange`). It checks nested
routes, transitions that change only query params, and engine routes. A route declares what it
needs:

```ts
import { requires } from '@benchdog-ts/ember/authz'

@requires({ action: 'read', kind: 'invoice', id: 'invoice_id' })
export default class InvoiceRoute extends Route {}
```

- `id`: a route param name, or a function of the params and query params.
- `idFromModel`: the id from the model. The guard checks it after the model loads.
- `tenant`: a param name or a function. The tenant of the principal must be the same.
- `when`: the guard checks only when it gives true (for example, for one query param).

The guard reads the requirement from the route info metadata, so it works in engines. You can
also declare routes by their full names: `setupRouter({ routes: { 'billing.index': { … } } })`.

When no one is signed in, the guard goes to the sign-in route and starts the sign-in flow of the
bridge. It keeps the target transition, and retries it after the sign-in. When the decisions do
not allow the route, it goes to the forbidden route. `onDenied(denial)` sees each denial; return
`false` to stay on the current route.

`{{#if (canVisit "invoices.show" invoice)}}` is true when the guard allows the route with its
models. Use it for links and menus.

### Data layer

```ts
import { authzFetch, authzRequestHandler } from '@benchdog-ts/ember/authz'

const fetch = authzFetch(authz) // a fetch that adds the token
manager.use([authzRequestHandler(authz), Fetch]) // WarpDrive / ember-data
```

Both add the token. A 401 starts the sign-in flow. A 403 goes to the forbidden route (or to
`onDenied`).

### Tests

```ts
import { setupAuthz, signInAs, signOut, authzBridge } from '@benchdog-ts/ember/authz/test-support'

setupAuthz(hooks, {
  principal: { id: 'val', kind: 'user', roles: [] },
  decisions: { 'read:invoice': true },
})
await signInAs(principal, { 'read:billing': true })
authzBridge().signInCalls // the calls to the sign-in flow
```

`setupAuthz` connects a fake session bridge with no network. The router guard of the app stays.
