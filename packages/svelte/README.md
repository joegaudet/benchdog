# @benchdog-ts/svelte

[Benchdog](https://ember-workbench.dev/benchdog/) stores for Svelte 4 and 5.

```svelte
<script>
  import { enabled, flagValue } from '@benchdog-ts/svelte'
  const newCheckout = enabled(client, 'new-checkout')
  const theme = flagValue(client, 'theme', 'classic')
</script>

{#if $newCheckout}<NewCheckout />{/if}
```

## Authz

`@benchdog-ts/svelte/authz` shows or hides UI from the decisions of Benchdog Authz. The server
makes the decisions with the page (`decisionsFor(authz, principal, checks)` in
`@benchdog-ts/authz`), and the front end only reads them: it never enforces. The server checks
each request again. A missing decision is no. It needs `@benchdog-ts/authz` (an optional peer
dependency).

```svelte
<script>
  import { can } from '@benchdog-ts/svelte/authz'
  const canVoid = can(client, 'void', 'invoice', invoice.id)
</script>
{#if $canVoid}<button>Void</button>{/if}
```
