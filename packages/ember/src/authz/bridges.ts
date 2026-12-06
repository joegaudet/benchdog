/**
 * A session bridge gives the token and the sign-in state of an auth library to the `authz`
 * service. Benchdog has no login of its own. The bridges use only the methods that they call,
 * so this package does not depend on the auth libraries.
 */
export interface SessionBridge {
  /** The bearer token for the API, or null when no one is signed in. */
  token(): Promise<string | null>
  /** Calls `listener` when the session changes (sign in, sign out, org switch). */
  subscribe(listener: () => void): () => void
  /** Starts the sign-in flow of the library. With none, the guard goes to the sign-in route. */
  signIn?(): Promise<void> | void
  signOut?(): Promise<void> | void
}

type Listener = () => void

/** A bridge for a library with no events: call `changed()` after a sign-in or sign-out. */
function manual(token: () => Promise<string | null>) {
  const listeners = new Set<Listener>()
  return {
    token,
    subscribe(listener: Listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    changed() {
      for (const l of [...listeners]) l()
    },
  }
}

// ember-simple-auth -----------------------------------------------------------------------

/** The part of the ember-simple-auth `session` service that the bridge reads. */
export interface SimpleAuthSessionLike {
  isAuthenticated: boolean
  data: { authenticated: Record<string, unknown> }
  on(event: 'authenticationSucceeded' | 'invalidationSucceeded', fn: Listener): unknown
  off(event: 'authenticationSucceeded' | 'invalidationSucceeded', fn: Listener): unknown
  invalidate(): Promise<void> | void
}

/**
 * ember-simple-auth, with any authenticator (OAuth2 password grant, OAuth2 implicit grant, or
 * an OIDC authenticator such as ember-simple-auth-oidc). The token is `access_token`, else
 * `id_token`, else `token` of `session.data.authenticated`. Give `tokenOf` for another key.
 */
export function simpleAuthBridge(
  session: SimpleAuthSessionLike,
  options: {
    tokenOf?: (authenticated: Record<string, unknown>) => string | undefined
    signIn?: () => Promise<void> | void
  } = {},
): SessionBridge {
  const tokenOf =
    options.tokenOf ??
    (a => [a.access_token, a.id_token, a.token].find(t => typeof t === 'string') as string)
  return {
    token: () =>
      Promise.resolve(
        session.isAuthenticated ? (tokenOf(session.data.authenticated) ?? null) : null,
      ),
    subscribe(listener) {
      session.on('authenticationSucceeded', listener)
      session.on('invalidationSucceeded', listener)
      return () => {
        session.off('authenticationSucceeded', listener)
        session.off('invalidationSucceeded', listener)
      }
    },
    ...(options.signIn ? { signIn: options.signIn } : {}),
    signOut: () => session.invalidate(),
  }
}

// @auth0/auth0-spa-js ---------------------------------------------------------------------

/** The part of an `Auth0Client` that the bridge calls. */
export interface Auth0ClientLike {
  isAuthenticated(): Promise<boolean>
  getTokenSilently(): Promise<string>
  loginWithRedirect(options?: { appState?: unknown }): Promise<void>
  logout(options?: unknown): Promise<void> | void
}

/**
 * `@auth0/auth0-spa-js`. The client has no events: call `changed()` after
 * `handleRedirectCallback`, and after an org switch.
 */
export function auth0Bridge(client: Auth0ClientLike): SessionBridge & { changed(): void } {
  return {
    ...manual(async () => ((await client.isAuthenticated()) ? client.getTokenSilently() : null)),
    signIn: () => client.loginWithRedirect(),
    signOut: () => client.logout(),
  }
}

// oidc-client-ts ---------------------------------------------------------------------------

/** The part of an oidc-client-ts `UserManager` that the bridge calls. */
export interface UserManagerLike {
  getUser(): Promise<{ access_token: string; expired?: boolean } | null>
  signinRedirect(): Promise<void>
  signoutRedirect(): Promise<void>
  events: {
    addUserLoaded(fn: Listener): unknown
    removeUserLoaded(fn: Listener): unknown
    addUserUnloaded(fn: Listener): unknown
    removeUserUnloaded(fn: Listener): unknown
  }
}

/** oidc-client-ts. An expired user is no user. */
export function oidcClientBridge(manager: UserManagerLike): SessionBridge {
  return {
    async token() {
      const user = await manager.getUser()
      return user && !user.expired ? user.access_token : null
    },
    subscribe(listener) {
      manager.events.addUserLoaded(listener)
      manager.events.addUserUnloaded(listener)
      return () => {
        manager.events.removeUserLoaded(listener)
        manager.events.removeUserUnloaded(listener)
      }
    },
    signIn: () => manager.signinRedirect(),
    signOut: () => manager.signoutRedirect(),
  }
}

// @clerk/clerk-js --------------------------------------------------------------------------

/** The part of a `Clerk` object that the bridge calls. */
export interface ClerkLike {
  session?: { getToken(): Promise<string | null> } | null
  addListener(fn: Listener): () => void
  redirectToSignIn(): Promise<unknown> | void
  signOut(): Promise<unknown> | void
}

/** `@clerk/clerk-js`. Clerk calls the listener on sign-in, sign-out and an organization switch. */
export function clerkBridge(clerk: ClerkLike): SessionBridge {
  return {
    token: async () => (clerk.session ? clerk.session.getToken() : null),
    subscribe: listener => clerk.addListener(() => listener()),
    signIn: async () => void (await clerk.redirectToSignIn()),
    signOut: async () => void (await clerk.signOut()),
  }
}

// Supabase ---------------------------------------------------------------------------------

/** The part of a Supabase client that the bridge calls. */
export interface SupabaseLike {
  auth: {
    getSession(): Promise<{ data: { session: { access_token: string } | null } }>
    onAuthStateChange(fn: (event: string) => void): {
      data: { subscription: { unsubscribe(): void } }
    }
    signOut(): Promise<unknown>
  }
}

/**
 * The Supabase web SDK. Supabase has many sign-in methods, so give `signIn` for yours, else the
 * guard goes to the sign-in route.
 */
export function supabaseBridge(
  supabase: SupabaseLike,
  options: { signIn?: () => Promise<void> | void } = {},
): SessionBridge {
  return {
    token: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
    subscribe(listener) {
      const { data } = supabase.auth.onAuthStateChange(() => listener())
      return () => data.subscription.unsubscribe()
    },
    ...(options.signIn ? { signIn: options.signIn } : {}),
    signOut: async () => void (await supabase.auth.signOut()),
  }
}

// Firebase ---------------------------------------------------------------------------------

/** The part of a Firebase web `Auth` that the bridge calls. */
export interface FirebaseAuthLike {
  currentUser: { getIdToken(): Promise<string> } | null
  onIdTokenChanged(fn: () => void): () => void
  signOut(): Promise<void>
}

/**
 * The Firebase web SDK (`getAuth()`). The listener runs on sign-in, sign-out and token refresh
 * (a refresh after a custom claim change gives new roles). Give `signIn` for your sign-in
 * method, else the guard goes to the sign-in route.
 */
export function firebaseBridge(
  auth: FirebaseAuthLike,
  options: { signIn?: () => Promise<void> | void } = {},
): SessionBridge {
  return {
    token: async () => (auth.currentUser ? auth.currentUser.getIdToken() : null),
    subscribe: listener => auth.onIdTokenChanged(() => listener()),
    ...(options.signIn ? { signIn: options.signIn } : {}),
    signOut: () => auth.signOut(),
  }
}
