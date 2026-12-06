import type { DirectoryAdapter, DirectoryUser } from '@benchdog-ts/authz'

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export interface Auth0DirectoryOptions {
  /** The Auth0 domain, for example `acme.us.auth0.com`. */
  domain: string
  /** A machine-to-machine application with access to the Management API. */
  clientId: string
  clientSecret: string
  /** The database connection for new users, for example `Username-Password-Authentication`. */
  connection: string
  /** Sends the invite link (a password change ticket). Default: the link is not sent. */
  sendInvite?(email: string, link: string): Promise<void>
  fetch?: Fetch
}

interface Auth0User {
  user_id: string
  email?: string
  name?: string
  blocked?: boolean
}

const toUser = (u: Auth0User): DirectoryUser => ({
  id: u.user_id,
  ...(u.email === undefined ? {} : { email: u.email }),
  ...(u.name === undefined ? {} : { name: u.name }),
  ...(u.blocked === undefined ? {} : { blocked: u.blocked }),
})

/** The Auth0 Management API as a directory (decision 12). */
export function auth0Directory(options: Auth0DirectoryOptions): DirectoryAdapter {
  const base = `https://${options.domain.replace(/^https:\/\//, '').replace(/\/$/, '')}`
  const request = options.fetch ?? ((url, init) => fetch(url, init))
  let token: { value: string; until: number } | undefined

  async function bearer(): Promise<string> {
    if (token && token.until > Date.now()) return token.value
    const response = await request(`${base}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: options.clientId,
        client_secret: options.clientSecret,
        audience: `${base}/api/v2/`,
      }),
    })
    if (!response.ok) throw new Error(`Auth0: the token request gave ${response.status}`)
    const data = (await response.json()) as { access_token: string; expires_in: number }
    token = { value: data.access_token, until: Date.now() + (data.expires_in - 60) * 1000 }
    return token.value
  }

  async function api<T>(method: string, path: string, body?: unknown): Promise<T | null> {
    const response = await request(`${base}/api/v2${path}`, {
      method,
      headers: {
        authorization: `Bearer ${await bearer()}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`Auth0: ${method} ${path} gave ${response.status}`)
    return response.status === 204 ? null : ((await response.json()) as T)
  }

  const user = (id: string) => `/users/${encodeURIComponent(id)}`

  return {
    async list({ query, limit = 50, cursor } = {}) {
      const page = Number(cursor ?? 0)
      const q = new URLSearchParams({
        per_page: String(limit),
        page: String(page),
        search_engine: 'v3',
      })
      if (query) q.set('q', `email:*${query}*`)
      const users = (await api<Auth0User[]>('GET', `/users?${q}`)) ?? []
      return {
        users: users.map(toUser),
        ...(users.length === limit ? { next: String(page + 1) } : {}),
      }
    },
    async get(id) {
      const found = await api<Auth0User>('GET', user(id))
      return found && toUser(found)
    },
    // Auth0 has no invite for a database user: make the user, then a password change ticket.
    async invite({ email, name }) {
      const password = `${crypto.randomUUID()}Aa1!`
      const made = await api<Auth0User>('POST', '/users', {
        email,
        connection: options.connection,
        password,
        email_verified: false,
        ...(name ? { name } : {}),
      })
      const ticket = await api<{ ticket: string }>('POST', '/tickets/password-change', {
        user_id: made!.user_id,
      })
      if (ticket && options.sendInvite) await options.sendInvite(email, ticket.ticket)
      return { id: made!.user_id }
    },
    block: async id => void (await api('PATCH', user(id), { blocked: true })),
    unblock: async id => void (await api('PATCH', user(id), { blocked: false })),
    remove: async id => void (await api('DELETE', user(id))),
    async setIdpRoles(id, roles, tenant) {
      const all = (await api<{ id: string; name: string }[]>('GET', '/roles?per_page=100')) ?? []
      const ids = roles.map(name => {
        const found = all.find(r => r.name === name)
        if (!found) throw new Error(`Auth0: no role "${name}"`)
        return found.id
      })
      const path = tenant
        ? `/organizations/${encodeURIComponent(tenant)}/members/${encodeURIComponent(id)}/roles`
        : `${user(id)}/roles`
      const current = ((await api<{ id: string }[]>('GET', path)) ?? []).map(r => r.id)
      const remove = current.filter(r => !ids.includes(r))
      const add = ids.filter(r => !current.includes(r))
      if (remove.length) await api('DELETE', path, { roles: remove })
      if (add.length) await api('POST', path, { roles: add })
    },
  }
}
