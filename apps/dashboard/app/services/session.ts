import Service, { service } from '@ember/service'
import { tracked } from '@glimmer/tracking'

import type ApiService from './api.ts'
import type { Environment, Me, Role } from './api.ts'

const RANK: Record<Role, number> = { viewer: 1, editor: 2, approver: 3, admin: 4 }

/** The signed-in user, the environments, and the environment the dashboard shows. */
export default class SessionService extends Service {
  @service declare api: ApiService

  @tracked me: Me | undefined
  @tracked environments: Environment[] = []
  @tracked capabilities: string[] = []
  @tracked backend = ''
  /** Does the backend have the audience routes (`/audience`, `/actors`, `/flags/<key>/check`)? */
  @tracked audience = false
  /** Does the backend have the Observe query routes (`/observe/...`)? */
  @tracked observe = false
  @tracked environment = ''
  /** The dashboard permissions in each environment (ADR 0105), or null when the host has no Authz. */
  @tracked permissions: Record<string, string[]> | null = null

  async load(): Promise<void> {
    const [me, environments, capabilities, permissions] = await Promise.all([
      this.api.me(),
      this.api.environments(),
      this.api.capabilities(),
      this.api.authzMe(),
    ])
    this.permissions = permissions
    this.me = me
    this.environments = environments
    this.capabilities = capabilities.capabilities
    this.backend = capabilities.backend
    this.audience = capabilities.audience === true
    this.observe = capabilities.observe === true
    if (!environments.some(e => e.name === this.environment))
      this.environment = environments[0]?.name ?? ''
  }

  get current(): Environment | undefined {
    return this.environments.find(e => e.name === this.environment)
  }

  role(env = this.environment): Role | undefined {
    return this.me?.roles[env]
  }

  get currentRole(): Role | undefined {
    return this.role()
  }

  can(role: Role, env = this.environment): boolean {
    const actual = this.role(env)
    return actual !== undefined && RANK[actual] >= RANK[role]
  }

  /** Does the host have Authz (the Access pages)? */
  get authz(): boolean {
    return this.permissions !== null
  }

  /** Has the user this dashboard permission in one environment or more? */
  allowed(permission: string): boolean {
    return Object.values(this.permissions ?? {}).some(list => list.includes(permission))
  }

  get canWrite(): boolean {
    return this.can('editor') && this.capabilities.includes('write')
  }
}

declare module '@ember/service' {
  interface Registry {
    session: SessionService
  }
}
