# Testing

## Node

Use a store in memory. It passes the same contract as the database stores.

```ts
import { MemoryStore, createBenchdog } from '@benchdog-ts/core'

const store = new MemoryStore()
const flagsClient = createBenchdog({ store, environment: 'test', flags })
```

## Ember

`setupBenchdog` gives each test a Benchdog with these values and no network. `setFlag` changes
one value in a test, and the templates render again.

```ts
import { setFlag, setupBenchdog } from '@benchdog-ts/ember/test-support'

module('Acceptance | checkout', function (hooks) {
  setupApplicationTest(hooks)
  setupBenchdog(hooks, { 'new-checkout': true })

  test('the old checkout', async function (assert) {
    setFlag('new-checkout', false)
    await visit('/checkout')
    // ...
  })
})
```

## Other front ends

The [browser client](/front-ends/browser-client.md) takes a `payload`, so a test needs no server.
`client.override(key, value)` changes one value.
