import type { DirectoryAdapter, DirectoryUser } from '@benchdog-ts/authz'

/** The part of a firebase-admin `UserRecord` that the adapter reads. */
export interface FirebaseUserRecord {
  uid: string
  email?: string
  displayName?: string
  disabled: boolean
  customClaims?: Record<string, unknown>
}

/** The methods of a firebase-admin `Auth` (or `TenantAwareAuth`) that the adapter calls. */
export interface FirebaseAuthLike {
  listUsers(
    maxResults?: number,
    pageToken?: string,
  ): Promise<{ users: FirebaseUserRecord[]; pageToken?: string }>
  getUser(uid: string): Promise<FirebaseUserRecord>
  createUser(props: { email: string; displayName?: string }): Promise<FirebaseUserRecord>
  updateUser(uid: string, props: { disabled: boolean }): Promise<FirebaseUserRecord>
  deleteUser(uid: string): Promise<void>
  setCustomUserClaims(uid: string, claims: Record<string, unknown> | null): Promise<void>
  generatePasswordResetLink(email: string): Promise<string>
}

export interface FirebaseDirectoryOptions {
  /** `getAuth()` of firebase-admin. */
  auth: FirebaseAuthLike
  /** The Auth of a tenant (Identity Platform), for example `auth.tenantManager().authForTenant`. */
  authForTenant?(tenant: string): FirebaseAuthLike
  /** Sends the invite link (a password reset link). Default: the link is not sent. */
  sendInvite?(email: string, link: string): Promise<void>
}

const toUser = (u: FirebaseUserRecord): DirectoryUser => {
  const roles = u.customClaims?.roles
  return {
    id: u.uid,
    ...(u.email ? { email: u.email } : {}),
    ...(u.displayName ? { name: u.displayName } : {}),
    blocked: u.disabled,
    ...(Array.isArray(roles)
      ? { roles: roles.filter((r): r is string => typeof r === 'string') }
      : {}),
  }
}

/**
 * Firebase Authentication (firebase-admin) as a directory (decision 12). The roles are the
 * `roles` custom claim, which the claim mapper of `@benchdog-ts/identity-firebase` reads.
 */
export function firebaseDirectory(options: FirebaseDirectoryOptions): DirectoryAdapter {
  const authOf = (tenant?: string) =>
    tenant && options.authForTenant ? options.authForTenant(tenant) : options.auth
  return {
    async list({ query, limit = 50, cursor } = {}) {
      const page = await options.auth.listUsers(limit, cursor)
      return {
        users: page.users.filter(u => !query || (u.email ?? '').includes(query)).map(toUser),
        ...(page.pageToken ? { next: page.pageToken } : {}),
      }
    },
    async get(id) {
      try {
        return toUser(await options.auth.getUser(id))
      } catch (e) {
        if ((e as { code?: string }).code === 'auth/user-not-found') return null
        throw e
      }
    },
    async invite({ email, name, tenant, roles }) {
      const auth = authOf(tenant)
      const made = await auth.createUser({ email, ...(name ? { displayName: name } : {}) })
      if (roles) await auth.setCustomUserClaims(made.uid, { roles })
      const link = await auth.generatePasswordResetLink(email)
      await options.sendInvite?.(email, link)
      return { id: made.uid }
    },
    block: async id => void (await options.auth.updateUser(id, { disabled: true })),
    unblock: async id => void (await options.auth.updateUser(id, { disabled: false })),
    remove: id => options.auth.deleteUser(id),
    async setIdpRoles(id, roles, tenant) {
      const auth = authOf(tenant)
      const current = (await auth.getUser(id)).customClaims ?? {}
      await auth.setCustomUserClaims(id, { ...current, roles })
    },
  }
}
