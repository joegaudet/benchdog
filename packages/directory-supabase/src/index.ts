import type { DirectoryAdapter, DirectoryUser } from '@benchdog-ts/authz'

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export interface SupabaseDirectoryOptions {
  /** The project URL, for example `https://abc.supabase.co`. */
  url: string
  /** The service role key. Keep it on the server. */
  serviceRoleKey: string
  fetch?: Fetch
}

interface SupabaseUser {
  id: string
  email?: string
  user_metadata?: { name?: string }
  app_metadata?: { roles?: string[]; tenant?: string }
  banned_until?: string | null
}

const toUser = (u: SupabaseUser): DirectoryUser => ({
  id: u.id,
  ...(u.email ? { email: u.email } : {}),
  ...(u.user_metadata?.name ? { name: u.user_metadata.name } : {}),
  blocked: Boolean(u.banned_until && Date.parse(u.banned_until) > Date.now()),
  ...(u.app_metadata?.roles ? { roles: u.app_metadata.roles } : {}),
})

/**
 * The Supabase Auth admin API as a directory (decision 12). The roles and the tenant are in
 * `app_metadata`, which the claim mapper of `@benchdog-ts/identity-supabase` reads.
 */
export function supabaseDirectory(options: SupabaseDirectoryOptions): DirectoryAdapter {
  const base = `${options.url.replace(/\/$/, '')}/auth/v1`
  const request = options.fetch ?? ((url, init) => fetch(url, init))

  async function api<T>(method: string, path: string, body?: unknown): Promise<T | null> {
    const response = await request(`${base}${path}`, {
      method,
      headers: {
        apikey: options.serviceRoleKey,
        authorization: `Bearer ${options.serviceRoleKey}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`Supabase: ${method} ${path} gave ${response.status}`)
    return (await response.json()) as T
  }
  const update = async (id: string, body: unknown) =>
    void (await api('PUT', `/admin/users/${encodeURIComponent(id)}`, body))

  return {
    // The admin API has no search: the filter on the email runs on one page.
    async list({ query, limit = 50, cursor } = {}) {
      const page = Number(cursor ?? 1)
      const got = await api<{ users: SupabaseUser[] }>(
        'GET',
        `/admin/users?page=${page}&per_page=${limit}`,
      )
      const users = got?.users ?? []
      return {
        users: users.filter(u => !query || (u.email ?? '').includes(query)).map(toUser),
        ...(users.length === limit ? { next: String(page + 1) } : {}),
      }
    },
    async get(id) {
      const found = await api<SupabaseUser>('GET', `/admin/users/${encodeURIComponent(id)}`)
      return found && toUser(found)
    },
    async invite({ email, tenant, roles }) {
      const made = await api<SupabaseUser>('POST', '/invite', { email })
      if (made && (tenant || roles))
        await update(made.id, {
          app_metadata: { ...(tenant ? { tenant } : {}), ...(roles ? { roles } : {}) },
        })
      return made ? { id: made.id } : {}
    },
    block: id => update(id, { ban_duration: '876000h' }),
    unblock: id => update(id, { ban_duration: 'none' }),
    remove: async id => void (await api('DELETE', `/admin/users/${encodeURIComponent(id)}`)),
    setIdpRoles: (id, roles, tenant) =>
      update(id, { app_metadata: { ...(tenant ? { tenant } : {}), roles } }),
  }
}
