# @benchdog-ts/ember

[Benchdog](https://joegaudet.com/benchdog/) feature flags in Ember 5.12+ (Embroider + Vite, `.gts`).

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
- `<BenchdogToolbar />` lists the flags and switches boolean flags with local overrides. Render
  it only in development.
- Types: add your declarations to `BenchdogRegistry`:

```ts
declare module '@benchdog-ts/ember' {
  interface BenchdogRegistry {
    flags: typeof flags
  }
}
```

## Tests

```ts
import { setFlag, setupBenchdog } from '@benchdog-ts/ember/test-support'

setupBenchdog(hooks, { 'new-checkout': true })
// in a test:
setFlag('new-checkout', false)
```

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
