import type {
  BooleanKey,
  BrowserClient,
  Consent,
  ConsentState,
  FlagDeclarations,
  ValueOf,
} from '@benchdog-ts/client'
import { readable } from 'svelte/store'
import type { Readable } from 'svelte/store'

/** A store: is a boolean flag on? It updates when the value changes. */
export function enabled<D extends FlagDeclarations>(
  client: BrowserClient<D>,
  key: BooleanKey<D>,
): Readable<boolean> {
  return readable(client.enabled(key), set => client.subscribe(() => set(client.enabled(key))))
}

/** A store: the value of a flag, or the default. It updates when the value changes. */
export function flagValue<D extends FlagDeclarations, K extends keyof D & string>(
  client: BrowserClient<D>,
  key: K,
  defaultValue: ValueOf<D[K]>,
): Readable<ValueOf<D[K]>> {
  return readable(client.value(key, defaultValue), set =>
    client.subscribe(() => set(client.value(key, defaultValue))),
  )
}

/** A store: the consent state of a consent service. It updates after each choice. */
export function consentState(
  consent: Consent,
): Readable<{ state: ConsentState; hasChoice: boolean }> {
  const read = () => ({ state: consent.state(), hasChoice: consent.hasChoice() })
  return readable(read(), set => consent.subscribe(() => set(read())))
}
