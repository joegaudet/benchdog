# @benchdog-ts/client

The [Benchdog](https://ember-workbench.dev/benchdog/) browser client. The server evaluates the flags
for the signed-in user and sends only the results, so rules and other users stay on the server.

```ts
import { createClient, defineFlags, readPayload } from '@benchdog-ts/client'

const flags = defineFlags({ 'new-checkout': { type: 'boolean' } })
const benchdog = createClient({ flags, payload: readPayload(), live: true })

benchdog.enabled('new-checkout')
benchdog.subscribe(() => render())
```

- `readPayload()` reads `<script type="application/json" id="benchdog-payload">`, which the
  server puts in the page. Without a payload, `ready()` fetches `GET /benchdog/api/client`.
- `live: true` listens on `GET /benchdog/api/stream`, and fetches the values again after a change.
- `override(key, value)` sets a local value for development. `persistOverrides: true` keeps
  overrides in `localStorage`.
