import type { AuthzClient } from '@benchdog-ts/authz'
import { createContext, createElement, Fragment, useContext, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'

const Context = createContext<AuthzClient | null>(null)

/** Gives the Authz client (the decisions of the server) to the components below it. */
export function AuthzProvider(props: { client: AuthzClient; children?: ReactNode }) {
  return createElement(Context.Provider, { value: props.client }, props.children)
}

function useAuthzClient(): AuthzClient {
  const client = useContext(Context)
  if (!client)
    throw new Error('Benchdog Authz: put an <AuthzProvider client={...}> above this component')
  return client
}

/**
 * Does the decision of the server allow `action` on the resource? It only shows or hides UI;
 * the server checks each request again. The component re-renders when the decisions change.
 */
export function useCan(action: string, kind: string, id?: string): boolean {
  const client = useAuthzClient()
  const read = () => client.can(action, kind, id)
  return useSyncExternalStore(listener => client.subscribe(listener), read, read)
}

/** The principal of the decisions, or null. */
export function usePrincipal() {
  const client = useAuthzClient()
  const read = () => client.principal
  return useSyncExternalStore(listener => client.subscribe(listener), read, read)
}

/** Shows the children when the decision allows, else the fallback. */
export function Can(props: {
  action: string
  kind: string
  id?: string
  fallback?: ReactNode
  children?: ReactNode
}) {
  const allowed = useCan(props.action, props.kind, props.id)
  return createElement(Fragment, null, allowed ? props.children : (props.fallback ?? null))
}
