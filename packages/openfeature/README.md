# @benchdog-ts/openfeature

[OpenFeature](https://openfeature.dev) providers for [Benchdog](https://ember-workbench.dev/benchdog/).

```ts
import { OpenFeature } from '@openfeature/server-sdk'
import { BenchdogServerProvider } from '@benchdog-ts/openfeature'

await OpenFeature.setProviderAndWait(new BenchdogServerProvider(benchdog, { groups }))
await OpenFeature.getClient().getBooleanValue('new-checkout', false, {
  targetingKey: 'user:42',
  plan: 'pro',
})
```

The `targetingKey` is the actor id, and the other context fields are actor attributes. In the
browser, `new BenchdogWebProvider(client)` reads the payload that the server evaluated.
