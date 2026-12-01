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
