# React

A provider and hooks for React 18 and later.

```tsx
import { createClient, readPayload } from '@benchdog-ts/client'
import { BenchdogProvider, useEnabled, useFlagValue } from '@benchdog-ts/react'

const client = createClient({ flags, payload: readPayload(), live: true })

function App() {
  return (
    <BenchdogProvider client={client}>
      <Checkout />
    </BenchdogProvider>
  )
}

function Checkout() {
  const on = useEnabled<typeof flags>('new-checkout')
  const theme = useFlagValue<typeof flags, 'theme'>('theme', 'classic')
  return on ? <NewCheckout theme={theme} /> : <OldCheckout />
}
```

The hooks use `useSyncExternalStore`, so a component renders again when its value changes.
