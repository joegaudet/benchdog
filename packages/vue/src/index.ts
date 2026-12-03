import type {
  BooleanKey,
  BrowserClient,
  Consent,
  ConsentState,
  FlagDeclarations,
  ValueOf,
} from '@benchdog-ts/client'
import { inject, onScopeDispose, shallowRef } from 'vue'
import type { App, InjectionKey, Ref } from 'vue'

// Each app types its own client; the injection holds it without the flag types.
const KEY: InjectionKey<unknown> = Symbol('benchdog')

/** `app.use(createBenchdogPlugin(client))` gives the client to every component. */
export function createBenchdogPlugin<D extends FlagDeclarations>(client: BrowserClient<D>) {
  return {
    install(app: App) {
      app.provide(KEY, client)
    },
  }
}

function useClient<D extends FlagDeclarations>(): BrowserClient<D> {
  const client = inject(KEY)
  if (!client) throw new Error('Benchdog: install benchdogPlugin with your client first')
  return client as BrowserClient<D>
}

function track<D extends FlagDeclarations, T>(
  read: (client: BrowserClient<D>) => T,
): Readonly<Ref<T>> {
  const client = useClient<D>()
  const value = shallowRef(read(client))
  const stop = client.subscribe(() => (value.value = read(client)))
  onScopeDispose(stop)
  return value
}

/** Is a boolean flag on? The ref updates when the value changes. */
export function useEnabled<D extends FlagDeclarations>(key: BooleanKey<D>): Readonly<Ref<boolean>> {
  return track<D, boolean>(client => client.enabled(key))
}

/** The value of a flag, or the default. The ref updates when the value changes. */
export function useFlagValue<D extends FlagDeclarations, K extends keyof D & string>(
  key: K,
  defaultValue: ValueOf<D[K]>,
): Readonly<Ref<ValueOf<D[K]>>> {
  return track<D, ValueOf<D[K]>>(client => client.value(key, defaultValue))
}

/** The consent state of a consent service, as a ref that updates after each choice. */
export function useConsent(
  consent: Consent,
): Readonly<Ref<{ state: ConsentState; hasChoice: boolean }>> {
  const read = () => ({ state: consent.state(), hasChoice: consent.hasChoice() })
  const value = shallowRef(read())
  onScopeDispose(consent.subscribe(() => (value.value = read())))
  return value
}
