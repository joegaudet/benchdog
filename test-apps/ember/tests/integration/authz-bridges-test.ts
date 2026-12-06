import { module, test } from 'qunit'
import {
  auth0Bridge,
  clerkBridge,
  decisionsEndpoint,
  firebaseBridge,
  oidcClientBridge,
  simpleAuthBridge,
  supabaseBridge,
} from '@benchdog-ts/ember/authz'
import type { SessionBridge } from '@benchdog-ts/ember/authz'

/** Counts the calls of the listener, and unsubscribes. */
function watch(bridge: SessionBridge) {
  let calls = 0
  const stop = bridge.subscribe(() => calls++)
  return { calls: () => calls, stop }
}

module('Integration | authz session bridges', function () {
  test('ember-simple-auth: the token of the authenticator, and the session events', async function (assert) {
    const handlers = new Map<string, Set<() => void>>()
    const session = {
      isAuthenticated: false,
      data: { authenticated: {} as Record<string, unknown> },
      on: (e: string, fn: () => void) => handlers.set(e, (handlers.get(e) ?? new Set()).add(fn)),
      off: (e: string, fn: () => void) => handlers.get(e)?.delete(fn),
      invalidate() {
        session.isAuthenticated = false
      },
    }
    const bridge = simpleAuthBridge(session)
    assert.strictEqual(await bridge.token(), null)
    session.isAuthenticated = true
    session.data.authenticated = { id_token: 'oidc-id', access_token: 'oauth-access' }
    assert.strictEqual(await bridge.token(), 'oauth-access')
    session.data.authenticated = { id_token: 'oidc-id' }
    assert.strictEqual(await bridge.token(), 'oidc-id')
    const w = watch(bridge)
    handlers.get('authenticationSucceeded')!.forEach(fn => fn())
    handlers.get('invalidationSucceeded')!.forEach(fn => fn())
    assert.strictEqual(w.calls(), 2)
    w.stop()
    assert.strictEqual(handlers.get('authenticationSucceeded')!.size, 0)
    await bridge.signOut!()
    assert.strictEqual(await bridge.token(), null)
  })

  test('auth0-spa-js: the silent token, and changed() after the redirect callback', async function (assert) {
    let signedIn = false
    const calls: string[] = []
    const bridge = auth0Bridge({
      isAuthenticated: () => Promise.resolve(signedIn),
      getTokenSilently: () => Promise.resolve('a0-token'),
      loginWithRedirect: () => Promise.resolve(void calls.push('login')),
      logout: () => void calls.push('logout'),
    })
    assert.strictEqual(await bridge.token(), null)
    signedIn = true
    assert.strictEqual(await bridge.token(), 'a0-token')
    const w = watch(bridge)
    bridge.changed()
    assert.strictEqual(w.calls(), 1)
    await bridge.signIn!()
    await bridge.signOut!()
    assert.deepEqual(calls, ['login', 'logout'])
  })

  test('oidc-client-ts: the access token of a user that is not expired, and the user events', async function (assert) {
    let user: { access_token: string; expired?: boolean } | null = null
    const loaded = new Set<() => void>()
    const unloaded = new Set<() => void>()
    const bridge = oidcClientBridge({
      getUser: () => Promise.resolve(user),
      signinRedirect: () => Promise.resolve(),
      signoutRedirect: () => Promise.resolve(),
      events: {
        addUserLoaded: fn => loaded.add(fn),
        removeUserLoaded: fn => loaded.delete(fn),
        addUserUnloaded: fn => unloaded.add(fn),
        removeUserUnloaded: fn => unloaded.delete(fn),
      },
    })
    user = { access_token: 'oidc-at' }
    assert.strictEqual(await bridge.token(), 'oidc-at')
    user = { access_token: 'old', expired: true }
    assert.strictEqual(await bridge.token(), null)
    const w = watch(bridge)
    loaded.forEach(fn => fn())
    unloaded.forEach(fn => fn())
    assert.strictEqual(w.calls(), 2)
    w.stop()
    assert.strictEqual(loaded.size + unloaded.size, 0)
  })

  test('clerk-js: the session token, and the listener (also for an org switch)', async function (assert) {
    const listeners = new Set<() => void>()
    const clerk = {
      session: null as { getToken(): Promise<string | null> } | null,
      addListener: (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn)),
      redirectToSignIn: () => Promise.resolve(),
      signOut: () => Promise.resolve(),
    }
    const bridge = clerkBridge(clerk)
    assert.strictEqual(await bridge.token(), null)
    clerk.session = { getToken: () => Promise.resolve('clerk-jwt') }
    assert.strictEqual(await bridge.token(), 'clerk-jwt')
    const w = watch(bridge)
    listeners.forEach(fn => fn())
    assert.strictEqual(w.calls(), 1)
    w.stop()
    assert.strictEqual(listeners.size, 0)
  })

  test('Supabase: the access token of the session, and the auth state events', async function (assert) {
    let session: { access_token: string } | null = { access_token: 'sb-at' }
    let listener: ((event: string) => void) | undefined
    let stopped = false
    const bridge = supabaseBridge({
      auth: {
        getSession: () => Promise.resolve({ data: { session } }),
        onAuthStateChange: fn => (
          (listener = fn),
          { data: { subscription: { unsubscribe: () => void (stopped = true) } } }
        ),
        signOut: () => Promise.resolve((session = null)),
      },
    })
    assert.strictEqual(await bridge.token(), 'sb-at')
    const w = watch(bridge)
    listener!('SIGNED_IN')
    assert.strictEqual(w.calls(), 1)
    w.stop()
    assert.true(stopped)
    await bridge.signOut!()
    assert.strictEqual(await bridge.token(), null)
    assert.strictEqual(bridge.signIn, undefined, 'no sign-in flow: the guard uses the route')
  })

  test('Firebase: the ID token of the current user, and onIdTokenChanged', async function (assert) {
    let listener: (() => void) | undefined
    const auth = {
      currentUser: { getIdToken: () => Promise.resolve('fb-id') } as {
        getIdToken(): Promise<string>
      } | null,
      onIdTokenChanged: (fn: () => void) => ((listener = fn), () => (listener = undefined)),
      signOut: () => Promise.resolve(void (auth.currentUser = null)),
    }
    const bridge = firebaseBridge(auth)
    assert.strictEqual(await bridge.token(), 'fb-id')
    const w = watch(bridge)
    listener!()
    assert.strictEqual(w.calls(), 1)
    w.stop()
    assert.strictEqual(listener, undefined)
    await bridge.signOut!()
    assert.strictEqual(await bridge.token(), null)
  })

  test('decisionsEndpoint gets the decisions with the token; 401 is no one', async function (assert) {
    const payload = { principal: { id: 'val', kind: 'user' as const, roles: [] }, decisions: {} }
    let status = 200
    const seen: (string | null)[] = []
    const load = decisionsEndpoint('/authz/decisions', (_url, init) => {
      seen.push(new Headers(init?.headers).get('authorization'))
      return Promise.resolve(new Response(JSON.stringify(payload), { status }))
    })
    assert.deepEqual(await load('tok'), payload)
    assert.deepEqual(seen, ['Bearer tok'])
    status = 401
    assert.deepEqual(await load('tok'), { principal: null, decisions: {} })
    status = 500
    await assert.rejects(load('tok'))
  })
})
