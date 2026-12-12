---
name: benchdog
description: Add and use Benchdog feature flags, Authz (RBAC and ABAC) and Observe (RUM, traces, errors) in an Ember or Node app, and test them with the Benchdog harnesses and test support. Use when you declare or check a flag, gate a route or UI on a flag or an authz decision, mount the admin API, add RUM or session replay, or write a test for any of these.
---

# Benchdog

Benchdog gives feature flags, experiments, APM (Observe) and access control (Authz) to Ember,
Rails, Django and Node apps. It runs on your own servers.

Guide: https://ember-workbench.dev/benchdog/guide/

## Install

```bash
pnpm add @benchdog-ts/core @benchdog-ts/prisma @benchdog-ts/express @benchdog-ts/dashboard
pnpm add @benchdog-ts/ember        # an Ember app
pnpm add @benchdog-ts/client       # any other browser app
```

Use the package of your server in place of `@benchdog-ts/express`: `@benchdog-ts/hono`,
`@benchdog-ts/fastify`, `@benchdog-ts/next`, `@benchdog-ts/remix` or `@benchdog-ts/nestjs`.
Page: https://ember-workbench.dev/benchdog/guide/getting-started/installation.

## Flags on the server

```ts
import { createBenchdog, defineFlags } from '@benchdog-ts/core'
import { PrismaStore } from '@benchdog-ts/prisma'

const flags = defineFlags({
  'new-checkout': { type: 'boolean' },
  theme: { type: 'string', variations: ['classic', 'ocean'] },
})

const benchdog = createBenchdog({
  store: new PrismaStore(prisma),
  environment: 'production',
  flags,
})
await benchdog.ready()

benchdog.enabled('new-checkout', { id: `user:${user.id}` })
benchdog.value('theme', { id: `user:${user.id}` }, 'classic')
```

- Declare each flag one time with `defineFlags`. A wrong key, or a default of the wrong type, is
  a compile error.
- The actor id has a kind prefix (`user:42`).
- Mount the admin API on your server, for example
  `app.use('/benchdog/api', benchdog({ store, environments, authenticate, roleFor }))` from
  `@benchdog-ts/express`.
- The server puts the values of the flags with the `client` tag in the page (`clientPayload`).
  Rules and other users stay on the server.

Pages: https://ember-workbench.dev/benchdog/guide/concepts/flags,
https://ember-workbench.dev/benchdog/guide/servers/express.

## Flags in Ember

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

- The `benchdog` service reads `ENV.benchdog` from `config/environment.js` and the payload in
  the page.
- `requireFlag(this, 'new-checkout', 'index')` in the `beforeModel` of a route redirects when
  the flag is off.
- Add your flags to `BenchdogRegistry` (`declare module '@benchdog-ts/ember'`) for types.
- Render `<BenchdogToolbar />` only in development.

Page: https://ember-workbench.dev/benchdog/guide/front-ends/ember.

## Authz

The server makes each decision. The front end only reads the decisions to show or hide UI. It
never enforces. The server checks each request again. A missing decision is no.

```ts
import { MemoryGrantStore, createAuthz, memoryEngine } from '@benchdog-ts/authz'

const authz = createAuthz({ engine: memoryEngine(policy), grants: new MemoryGrantStore() })
await authz.can(principal, 'approve', { kind: 'invoice', id: '42', attributes: {} })
await authz.scope(principal, 'read', 'invoice') // a QueryPlan for an ORM adapter
```

- The login stays in your auth library. Benchdog does not make tokens.
- `decisionsFor(authz, principal, checks)` makes the decisions that the page gets.
- In Ember, register the service (`export { default } from '@benchdog-ts/ember/services/authz'`)
  and use `can`, `Can`, `requires` and `canVisit` from `@benchdog-ts/ember/authz`.
- Connect your auth library with a session bridge (`clerkBridge`, `auth0Bridge`,
  `simpleAuthBridge`, `oidcClientBridge`, `supabaseBridge`, `firebaseBridge`).

```gts
import { Button } from '@ember-joinery/ember'
import { can } from '@benchdog-ts/ember/authz'

<template>
  {{#if (can "void" "invoice" @invoice.id)}}<Button>Void</Button>{{/if}}
</template>
```

Pages: https://ember-workbench.dev/benchdog/guide/authz/concepts,
https://ember-workbench.dev/benchdog/guide/authz/ember-router,
https://ember-workbench.dev/benchdog/guide/authz/node.

## Observe (RUM)

```ts
import { createConsent } from '@benchdog-ts/client'
import { createRum } from '@benchdog-ts/rum'

const consent = createConsent({ mode: 'opt-in', version: '2026-12' })
const rum = createRum({
  endpoint: 'https://otel.shop.example',
  service: 'shop-web',
  environment: 'production',
  release: '1.4.0',
  consent,
  propagate: ['https://api.shop.example'],
})
await rum.track('checkout.completed', { total: 42 })
```

- All data goes as OTLP to the OpenTelemetry Collector, then to ClickHouse.
- Session replay is `startReplay` from `@benchdog-ts/rum/replay`. It masks all text and input
  values. Unmask only with the `unmask` rules or `data-benchdog-unmask`.
- Do not put personal data in an event name or its attributes.

Pages: https://ember-workbench.dev/benchdog/guide/observe/overview,
https://ember-workbench.dev/benchdog/guide/observe/rum.

## Tests

`setupBenchdog` gives each test the flag values that you give it, and no network. Use the
harnesses and the `.should` matchers of `@harnessed-ts/should`. Do not query the DOM in a
component or acceptance test.

```bash
pnpm add -D @harnessed-ts/core @harnessed-ts/ember @harnessed-ts/page @harnessed-ts/should
```

Import `@harnessed-ts/should/register` one time in `tests/test-helper.ts`.

```gts
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { ToolbarHarness, setFlag, setupBenchdog } from '@benchdog-ts/ember/test-support'

setupBenchdog(hooks, { 'new-checkout': true })

test('the toolbar shows the override', async function () {
  setFlag('new-checkout', false)
  await render(<template><BenchdogToolbar /></template>)
  const toolbar = new ToolbarHarness(ember())
  await toolbar.flag('new-checkout').isOn().should.be.false()
})
```

- Await each `should`. A `.should` check is not a QUnit assertion, so a test with only `.should`
  checks must accept zero QUnit assertions.
- For one test object per screen, write a page harness with `PageHarness` from
  `@harnessed-ts/page`.
- For Authz, use `setupAuthz`, `signInAs` and `signOut` from
  `@benchdog-ts/ember/authz/test-support`. It connects a fake session bridge with no network.

Pages: https://ember-workbench.dev/benchdog/guide/operations/testing,
https://ember-workbench.dev/benchdog/guide/authz/testing.

## Workbench rules

- **Tests:** a component, integration or acceptance test uses a Harnessed harness and the
  `@harnessed-ts/should` matchers. Plain logic with no UI can use the assertions of the test
  runner.
- **UI:** a demo, a story or an app screen uses the components of Joinery
  (`@ember-joinery/ember`), not a raw `<button>`, `<input>`, `<select>` or `<table>`.
- **Closed sets:** a closed set of string values in Ember code (for example a list of roles or
  tabs) is a Real Enums class from `@real-enums/core`, not a string union.
