# @benchdog-ts/vue

[Benchdog](https://ember-workbench.dev/benchdog/) for Vue 3.

```ts
import { createClient, readPayload } from '@benchdog-ts/client'
import { createBenchdogPlugin, useEnabled, useFlagValue } from '@benchdog-ts/vue'

app.use(createBenchdogPlugin(createClient({ flags, payload: readPayload(), live: true })))

const on = useEnabled<typeof flags>('new-checkout') // Ref<boolean>
const theme = useFlagValue<typeof flags, 'theme'>('theme', 'classic')
```

## Authz

`@benchdog-ts/vue/authz` shows or hides UI from the decisions of Benchdog Authz. The server
makes the decisions with the page (`decisionsFor(authz, principal, checks)` in
`@benchdog-ts/authz`), and the front end only reads them: it never enforces. The server checks
each request again. A missing decision is no. It needs `@benchdog-ts/authz` (an optional peer
dependency).

```ts
app.use(createAuthzPlugin(new AuthzClient(decisions)))
// <Can action="void" kind="invoice" :id="invoice.id"><button>Void</button></Can>
const canVoid = useCan('void', 'invoice', invoice.id) // a computed ref
```
