# @benchdog-ts/core

The TypeScript core of [Benchdog](https://ember-workbench.dev/benchdog/), feature flags for Ember,
Rails, Django and Node. It runs in Node, browsers and edge runtimes. It passes every shared
vector in `spec/vectors`.

```ts
import { MemoryStore, createBenchdog, defineFlags } from '@benchdog-ts/core'

const flags = defineFlags({
  'new-checkout': { type: 'boolean' },
  theme: { type: 'string', variations: ['classic', 'ocean'] },
})

const benchdog = createBenchdog({
  store: new MemoryStore(),
  environment: 'production',
  flags,
  groups: { admins: actor => actor.attributes?.admin === true },
})
await benchdog.ready()

benchdog.enabled('new-checkout', { id: 'user:42' }) // boolean
benchdog.value('theme', { id: 'user:42' }, 'classic') // 'classic' | 'ocean'
```

A wrong key, or a default of the wrong type, is a compile error.

## What is in it

- `evaluate(flagSet, key, context, defaultValue, options)`: one evaluation (SPEC section 5).
- `createBenchdog(options)`: a client that keeps a snapshot of one environment. A `ChangeFeed`
  or `pollIntervalMs` loads it again after a change.
- `FlagStore` and `MemoryStore`: a store applies a change and appends its audit entry in one
  step.
- `clientPayload(flagSet, context)`: the values of the flags with the `client` tag, for a
  browser.
- `canonicalJson`, `hashAuditEntry`, `verifyAuditChain`: the audit hash chain (SPEC section 8).
- `bucket(text)`: Flipper's bucket function.
