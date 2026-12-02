# Svelte

Stores for Svelte 4 and 5.

```svelte
<script>
  import { enabled, flagValue } from '@benchdog-ts/svelte'

  const newCheckout = enabled(client, 'new-checkout')
  const theme = flagValue(client, 'theme', 'classic')
</script>

{#if $newCheckout}<NewCheckout theme={$theme} />{/if}
```

`client` is a [browser client](/front-ends/browser-client.md). Each store updates when its value
changes.
