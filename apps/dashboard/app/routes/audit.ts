import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class AuditRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  async model() {
    const env = this.session.environment
    const [page, verification] = await Promise.all([
      this.api.audit(env, { limit: 100 }),
      this.api.verify(env),
    ])
    return { entries: page.entries, verification }
  }
}
