# @benchdog-ts/svelte

[Benchdog](https://joegaudet.com/benchdog/) stores for Svelte 4 and 5.

```svelte
<script>
  import { enabled, flagValue } from '@benchdog-ts/svelte'
  const newCheckout = enabled(client, 'new-checkout')
  const theme = flagValue(client, 'theme', 'classic')
</script>

{#if $newCheckout}<NewCheckout />{/if}
```
