import type { BooleanKey, BrowserClient, FlagDeclarations, ValueOf } from '@benchdog-ts/client'
import { createContext, createElement, useContext, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'

// Each app types its own client; the context holds it without the flag types.
const Context = createContext<unknown>(null)

/** Gives the client to the components below it. */
export function BenchdogProvider<D extends FlagDeclarations>(props: {
  client: BrowserClient<D>
  children?: ReactNode
}) {
  return createElement(Context.Provider, { value: props.client }, props.children)
}

function useClient<D extends FlagDeclarations>(): BrowserClient<D> {
  const client = useContext(Context)
  if (!client)
    throw new Error('Benchdog: put a <BenchdogProvider client={...}> above this component')
  return client as BrowserClient<D>
}

/** Is a boolean flag on? The component re-renders when the value changes. */
export function useEnabled<D extends FlagDeclarations>(key: BooleanKey<D>): boolean {
  const client = useClient<D>()
  return useSyncExternalStore(
    listener => client.subscribe(listener),
    () => client.enabled(key),
    () => client.enabled(key),
  )
}

/** The value of a flag, or the default. The component re-renders when the value changes. */
export function useFlagValue<D extends FlagDeclarations, K extends keyof D & string>(
  key: K,
  defaultValue: ValueOf<D[K]>,
): ValueOf<D[K]> {
  const client = useClient<D>()
  const read = () => client.value(key, defaultValue)
  return useSyncExternalStore(listener => client.subscribe(listener), read, read)
}
