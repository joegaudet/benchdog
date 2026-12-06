/** A member of a tenant, with the roles that grants give in it. */
export interface Member {
  id: string
  name?: string
  roles: string[]
}

interface Grant {
  subject: string
  role: string
  effect?: 'allow' | 'deny'
  tenant?: string
  resource?: { kind: string; id: string }
}

export interface ElementsClientOptions {
  /** The admin API, for example `/benchdog/api`. */
  base: string
  /** The fetch function. Default: the global `fetch`, with the cookies of the page. */
  fetch?: (url: string, init?: RequestInit) => Promise<Response>
}

/**
 * The data of the embeddable components, from the Authz admin routes (`/authz/users`,
 * `/authz/grants`, `/authz/roles`). The host's own admin API checks the permissions of the
 * signed-in admin; these components only call it. Framework-free: the React and Ember
 * components use it.
 */
export class ElementsClient {
  readonly #base: string
  readonly #fetch: (url: string, init?: RequestInit) => Promise<Response>

  constructor(options: ElementsClientOptions) {
    this.#base = options.base.replace(/\/$/, '')
    this.#fetch =
      options.fetch ??
      ((url, init) => globalThis.fetch(url, { credentials: 'same-origin', ...init }))
  }

  async #call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await this.#fetch(`${this.#base}${path}`, {
      method,
      headers: {
        'x-benchdog-source': 'dashboard',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const data = response.status === 204 ? undefined : ((await response.json()) as unknown)
    if (!response.ok) {
      const title = (data as { title?: string } | undefined)?.title
      throw new Error(title ?? `Benchdog Authz: ${method} ${path} gave ${response.status}`)
    }
    return data as T
  }

  /** The members of a tenant: the users with an allow grant of a role in the tenant. */
  async members(tenant: string): Promise<Member[]> {
    const [{ users }, { grants }] = await Promise.all([
      this.#call<{ users: { id: string; name?: string }[] }>('GET', '/authz/users'),
      this.#call<{ grants: Grant[] }>('GET', '/authz/grants'),
    ])
    const roles = new Map<string, string[]>()
    for (const g of grants)
      if (g.tenant === tenant && !g.resource && (g.effect ?? 'allow') === 'allow')
        roles.set(g.subject, [...(roles.get(g.subject) ?? []), g.role].sort())
    const names = new Map(users.map(u => [u.id, u.name]))
    return [...roles.keys()].sort().map(id => {
      const name = names.get(id)
      return { id, ...(name === undefined ? {} : { name }), roles: roles.get(id)! }
    })
  }

  /** The role names that a picker can give. */
  async roles(): Promise<string[]> {
    const { roles } = await this.#call<{ roles: Record<string, unknown> }>('GET', '/authz/roles')
    return Object.keys(roles).sort()
  }

  /**
   * Sets the one role of a member in a tenant: it revokes the other role grants of the member
   * in the tenant, then grants the role. `null` removes the member from the tenant.
   */
  async setRole(
    subject: string,
    tenant: string,
    role: string | null,
    reason: string,
  ): Promise<void> {
    const { grants } = await this.#call<{ grants: Grant[] }>(
      'GET',
      `/authz/grants?subject=${encodeURIComponent(subject)}`,
    )
    for (const g of grants)
      if (
        g.tenant === tenant &&
        !g.resource &&
        (g.effect ?? 'allow') === 'allow' &&
        g.role !== role
      )
        await this.#call('POST', '/authz/grants/revoke', { grant: g, reason })
    if (role !== null && !grants.some(g => g.tenant === tenant && !g.resource && g.role === role))
      await this.#call('POST', '/authz/grants', { grant: { subject, role, tenant }, reason })
  }
}
