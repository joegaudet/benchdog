# OpenFeature

[OpenFeature](https://openfeature.dev) providers for the server and for the browser.

## The server

The server provider evaluates from the snapshot of a Benchdog client, so an evaluation does no
I/O.

```ts
import { OpenFeature } from '@openfeature/server-sdk'
import { BenchdogServerProvider } from '@benchdog-ts/openfeature'

await OpenFeature.setProviderAndWait(new BenchdogServerProvider(flagsClient, { groups }))
await OpenFeature.getClient().getBooleanValue('new-checkout', false, {
  targetingKey: 'user:42',
  plan: 'pro',
})
```

The `targetingKey` is the actor id, and the other context fields are actor attributes.

## The browser

`new BenchdogWebProvider(client)` reads the payload that the server evaluated. The reason is
`CACHED`.

```ts
import { OpenFeature } from '@openfeature/web-sdk'
import { BenchdogWebProvider } from '@benchdog-ts/openfeature'

await OpenFeature.setProviderAndWait(new BenchdogWebProvider(client))
```
