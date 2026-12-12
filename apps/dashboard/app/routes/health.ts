import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class HealthRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  /** `kept` is `false` when the backend has no metric store. */
  async model() {
    const guards = await this.api.guards(this.session.environment)
    return { guards: guards ?? [], kept: guards !== null }
  }
}
