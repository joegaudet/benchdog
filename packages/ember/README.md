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

```gts
import { ember } from '@harnessed-ts/ember'
import { ToolbarHarness, setFlag, setupBenchdog } from '@benchdog-ts/ember/test-support'

setupBenchdog(hooks, { 'new-checkout': true })

// in a test:
setFlag('new-checkout', false)
await render(<template><BenchdogToolbar /></template>)
const toolbar = new ToolbarHarness(ember())
await toolbar.flag('new-checkout').isOn().should.be.false()
```

`ToolbarHarness` and `ToolbarFlagHarness` are [Harnessed](https://joegaudet.com/harnessed/guide/)
harnesses. The `.should` checks come from `@harnessed-ts/should/register`. The
[testing guide](https://joegaudet.com/benchdog/guide/operations/testing) shows a page harness and
an acceptance test.
