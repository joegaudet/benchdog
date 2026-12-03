import type { AuthzClient, DecisionsPayload } from '@benchdog-ts/authz'
import { readable } from 'svelte/store'
import type { Readable } from 'svelte/store'

/**
 * A store: does the decision of the server allow `action` on the resource? It only shows or
 * hides UI; the server checks each request again. It updates when the decisions change.
 *
 * ```svelte
 * {#if $canVoid}<button>Void</button>{/if}
 * ```
 */
export function can(
  client: AuthzClient,
  action: string,
  kind: string,
  id?: string,
): Readable<boolean> {
  const read = () => client.can(action, kind, id)
  // The start function sets the value again: the decisions can change before a subscriber comes.
  return readable(read(), set => {
    set(read())
    return client.subscribe(() => set(read()))
  })
}

/** A store: the principal of the decisions, or null. */
export function principal(client: AuthzClient): Readable<DecisionsPayload['principal']> {
  return readable(client.principal, set => {
    set(client.principal)
    return client.subscribe(() => set(client.principal))
  })
}
