# Vue

A plugin and composables for Vue 3.

```ts
import { createClient, readPayload } from '@benchdog-ts/client'
import { createBenchdogPlugin, useEnabled, useFlagValue } from '@benchdog-ts/vue'

app.use(createBenchdogPlugin(createClient({ flags, payload: readPayload(), live: true })))

// In setup():
const on = useEnabled<typeof flags>('new-checkout') // Ref<boolean>
const theme = useFlagValue<typeof flags, 'theme'>('theme', 'classic')
```

Each ref updates when its value changes.
