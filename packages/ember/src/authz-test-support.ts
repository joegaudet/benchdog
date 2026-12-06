import type { DecisionsPayload } from '@benchdog-ts/authz'
import { getContext, settled } from '@ember/test-helpers'
import type { TestContext } from '@ember/test-helpers'

import type { SessionBridge } from './authz/bridges.ts'
import type AuthzService from './services/authz.ts'

interface Hooks {
  beforeEach(fn: (this: TestContext) => void | Promise<void>): void
}

type Principal = NonNullable<DecisionsPayload['principal']>

/** A session bridge for tests. `signIn` and `signOut` change the session at once. */
export interface FakeSessionBridge extends SessionBridge {
  /** The decisions that the fake server gives for the session. */
  payload: DecisionsPayload
  /** The number of calls to `signIn` (the sign-in flow of the library). */
  signInCalls: number
  /** Changes the session and tells the service. */
  set(payload: DecisionsPayload): void
  load(token: string): Promise<DecisionsPayload>
}

/** Makes a fake session bridge. The token is `test:<principal id>`. */
export function fakeSessionBridge(
  payload: DecisionsPayload = { principal: null, decisions: {} },
): FakeSessionBridge {
  const listeners = new Set<() => void>()
  const bridge: FakeSessionBridge = {
    payload,
    signInCalls: 0,
    token: () =>
      Promise.resolve(bridge.payload.principal ? `test:${bridge.payload.principal.id}` : null),
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    signIn() {
      bridge.signInCalls++
    },
    signOut() {
      bridge.set({ principal: null, decisions: {} })
    },
    set(next) {
      bridge.payload = next
      for (const l of [...listeners]) l()
    },
    load: () => Promise.resolve(bridge.payload),
  }
  return bridge
}

const authzOf = (owner: TestContext['owner']) => owner.lookup('service:authz') as AuthzService

/**
 * Gives each test an `authz` service with a fake session bridge and no network:
 *
 * ```ts
 * setupAuthz(hooks, { principal: { id: 'val', kind: 'user', roles: ['viewer'] },
 *   decisions: { 'read:invoice': true } })
 * ```
 *
 * With no `principal`, no one is signed in. The router guard of the app stays as the app set it.
 */
export function setupAuthz(hooks: Hooks, payload: Partial<DecisionsPayload> = {}): void {
  hooks.beforeEach(async function () {
    const bridge = fakeSessionBridge({
      principal: payload.principal ?? null,
      decisions: payload.decisions ?? {},
    })
    await authzOf(this.owner).connect({ bridge, load: bridge.load })
  })
}

/** The fake bridge of the current test. */
export function authzBridge(): FakeSessionBridge {
  const { owner } = getContext() as TestContext
  const bridge = authzOf(owner).bridge
  if (!bridge || !('signInCalls' in bridge)) throw new Error('Call setupAuthz(hooks) first')
  return bridge as FakeSessionBridge
}

/** Signs in as the principal, with these decisions of the server. Templates re-render. */
export async function signInAs(
  principal: Principal,
  decisions: Record<string, boolean> = {},
): Promise<void> {
  authzBridge().set({ principal, decisions })
  await settled()
}

/** Signs out. */
export async function signOut(): Promise<void> {
  authzBridge().set({ principal: null, decisions: {} })
  await settled()
}
