# @benchdog-ts/react

[Benchdog](https://joegaudet.com/benchdog/) for React 18 and later.

```tsx
import { createClient, readPayload } from '@benchdog-ts/client'
import { BenchdogProvider, useEnabled, useFlagValue } from '@benchdog-ts/react'

const client = createClient({ flags, payload: readPayload(), live: true })

<BenchdogProvider client={client}><App /></BenchdogProvider>

const on = useEnabled<typeof flags>('new-checkout')
const theme = useFlagValue<typeof flags, 'theme'>('theme', 'classic')
```

The hooks use `useSyncExternalStore`, so a component re-renders when its value changes.
