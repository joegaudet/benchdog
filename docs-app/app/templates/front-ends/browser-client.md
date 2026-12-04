# Browser Client

The server evaluates the flags that have the `client` tag, and sends only the results. Rules and
other users stay on the server.

```ts
import { createClient, readPayload } from '@benchdog-ts/client'

const client = createClient({ flags, payload: readPayload(), live: true })
client.enabled('new-checkout')
client.value('theme', 'classic')
```

## The payload

`readPayload()` reads the JSON in `<script id="benchdog-payload">`. The server writes it with
`flagsClient.payload(actor)`. Without a payload, `ready()` fetches one from `GET /client` of the
admin API.

## Live values

With `live: true`, the client listens on `GET /stream`, and fetches the payload again after each
change. `subscribe(listener)` tells your code about each change.

## Overrides

`client.override(key, value)` sets a local value that has priority over the server, for development
and tests. With `persistOverrides: true`, the overrides stay after a reload.

The [Ember](/front-ends/ember.md), [React](/front-ends/react.md), [Vue](/front-ends/vue.md) and
[Svelte](/front-ends/svelte.md) packages use this client.
