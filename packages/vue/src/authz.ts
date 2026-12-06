import type { AuthzClient } from '@benchdog-ts/authz'
import { computed, defineComponent, inject, onScopeDispose, shallowRef } from 'vue'
import type { App, ComputedRef, InjectionKey, PropType } from 'vue'

const KEY: InjectionKey<AuthzClient> = Symbol('benchdog-authz')

/** `app.use(createAuthzPlugin(client))`: gives the decisions of the server to the app. */
export function createAuthzPlugin(client: AuthzClient) {
  return { install: (app: App) => app.provide(KEY, client) }
}

function useAuthzClient(): AuthzClient {
  const client = inject(KEY, null)
  if (!client) throw new Error('Benchdog Authz: install createAuthzPlugin(client) first')
  return client
}

/** A tick that changes when the decisions change, so computed values read them again. */
function useVersion() {
  const client = useAuthzClient()
  const version = shallowRef(0)
  onScopeDispose(client.subscribe(() => version.value++))
  return { client, version }
}

/** Does the decision of the server allow `action` on the resource? It only shows or hides UI. */
export function useCan(action: string, kind: string, id?: string): ComputedRef<boolean> {
  const { client, version } = useVersion()
  return computed(() => (version.value, client.can(action, kind, id)))
}

/** The principal of the decisions, or null. */
export function usePrincipal() {
  const { client, version } = useVersion()
  return computed(() => (version.value, client.principal))
}

/** `<Can action="void" kind="invoice" :id="id">`: the default slot, else the `fallback` slot. */
export const Can = defineComponent({
  name: 'Can',
  props: {
    action: { type: String, required: true },
    kind: { type: String, required: true },
    id: { type: String as PropType<string | undefined>, default: undefined },
  },
  setup(props, { slots }) {
    const { client, version } = useVersion()
    return () => {
      void version.value
      return client.can(props.action, props.kind, props.id) ? slots.default?.() : slots.fallback?.()
    }
  },
})
