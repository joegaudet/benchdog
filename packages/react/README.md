# @benchdog-ts/react

[Benchdog](https://ember-workbench.dev/benchdog/) for React 18 and later.

```tsx
import { createClient, readPayload } from '@benchdog-ts/client'
import { BenchdogProvider, useEnabled, useFlagValue } from '@benchdog-ts/react'

const client = createClient({ flags, payload: readPayload(), live: true })

<BenchdogProvider client={client}><App /></BenchdogProvider>

const on = useEnabled<typeof flags>('new-checkout')
const theme = useFlagValue<typeof flags, 'theme'>('theme', 'classic')
```

The hooks use `useSyncExternalStore`, so a component re-renders when its value changes.

## Authz

`@benchdog-ts/react/authz` shows or hides UI from the decisions of Benchdog Authz. The server
makes the decisions with the page (`decisionsFor(authz, principal, checks)` in
`@benchdog-ts/authz`), and the front end only reads them: it never enforces. The server checks
each request again. A missing decision is no. It needs `@benchdog-ts/authz` (an optional peer
dependency).

```tsx
<AuthzProvider client={new AuthzClient(decisions)}>
  <Can action="void" kind="invoice" id={invoice.id} fallback={null}>
    <button>Void</button>
  </Can>
</AuthzProvider>
```

`useCan(action, kind, id?)` and `usePrincipal()` are the hooks.
