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

/** The part of `@benchdog-ts/rum` that the router spans use. */
export interface RumLike {
  route(to: string, from?: string): () => void
}

/** The part of a Vue Router that the router spans use. */
interface RouterLike {
  beforeEach(guard: (to: RouteLike, from: RouteLike) => void): () => void
  afterEach(hook: (to: RouteLike) => void): () => void
}
interface RouteLike {
  name?: string | symbol | null
  path: string
}

const routeName = (route: RouteLike) =>
  typeof route.name === 'string' && route.name ? route.name : route.path

/**
 * A route span for each navigation of a Vue Router: from `beforeEach` to `afterEach`. Returns a
 * function that removes the hooks.
 */
export function instrumentRouter(router: RouterLike, rum: RumLike): () => void {
  let end: (() => void) | undefined
  const removeBefore = router.beforeEach((to, from) => {
    end?.()
    end = rum.route(routeName(to), from.path === '/' && !from.name ? undefined : routeName(from))
  })
  const removeAfter = router.afterEach(() => {
    end?.()
    end = undefined
  })
  return () => {
    removeBefore()
    removeAfter()
  }
}
