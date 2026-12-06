import type { DirectoryAdapter, DirectoryUser } from '@benchdog-ts/authz'

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export interface ClerkDirectoryOptions {
  /** The secret key of the Clerk instance (`sk_...`). */
  secretKey: string
  fetch?: Fetch
}

interface ClerkUser {
  id: string
  first_name?: string | null
  last_name?: string | null
  banned?: boolean
  primary_email_address_id?: string | null
  email_addresses?: { id: string; email_address: string }[]
}

const toUser = (u: ClerkUser): DirectoryUser => {
  const email = (u.email_addresses ?? []).find(e => e.id === u.primary_email_address_id)
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ')
  return {
    id: u.id,
    ...(email ? { email: email.email_address } : {}),
    ...(name ? { name } : {}),
    ...(u.banned === undefined ? {} : { blocked: u.banned }),
  }
}

/** Clerk role keys have the `org:` prefix. The claim mapper takes it away. */
const roleKey = (role: string) => (role.startsWith('org:') ? role : `org:${role}`)

/** The Clerk Backend API as a directory (decision 12). Roles are organization roles. */
export function clerkDirectory(options: ClerkDirectoryOptions): DirectoryAdapter {
  const request = options.fetch ?? ((url, init) => fetch(url, init))

  async function api<T>(method: string, path: string, body?: unknown): Promise<T | null> {
    const response = await request(`https://api.clerk.com/v1${path}`, {
      method,
      headers: {
        authorization: `Bearer ${options.secretKey}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`Clerk: ${method} ${path} gave ${response.status}`)
    return (await response.json()) as T
  }

  return {
    async list({ query, limit = 50, cursor } = {}) {
      const offset = Number(cursor ?? 0)
      const q = new URLSearchParams({ limit: String(limit), offset: String(offset) })
      if (query) q.set('query', query)
      const users = (await api<ClerkUser[]>('GET', `/users?${q}`)) ?? []
      return {
        users: users.map(toUser),
        ...(users.length === limit ? { next: String(offset + limit) } : {}),
      }
    },
    async get(id) {
      const found = await api<ClerkUser>('GET', `/users/${encodeURIComponent(id)}`)
      return found && toUser(found)
    },
    async invite({ email, tenant, roles }) {
      if (tenant)
        await api('POST', `/organizations/${encodeURIComponent(tenant)}/invitations`, {
          email_address: email,
          role: roleKey(roles?.[0] ?? 'member'),
        })
      else await api('POST', '/invitations', { email_address: email })
      return {}
    },
    block: async id => void (await api('POST', `/users/${encodeURIComponent(id)}/ban`)),
    unblock: async id => void (await api('POST', `/users/${encodeURIComponent(id)}/unban`)),
    remove: async id => void (await api('DELETE', `/users/${encodeURIComponent(id)}`)),
    async setIdpRoles(id, roles, tenant) {
      if (!tenant) throw new Error('Clerk: a role belongs to an organization: give the tenant')
      if (roles.length !== 1) throw new Error('Clerk: a membership has one role')
      await api(
        'PATCH',
        `/organizations/${encodeURIComponent(tenant)}/memberships/${encodeURIComponent(id)}`,
        { role: roleKey(roles[0]!) },
      )
    },
  }
}
