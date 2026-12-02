import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class AudienceRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  /** `audience` is `null` when the backend does not have the audience API. Segments work there. */
  async model() {
    const env = this.session.environment
    const [{ set }, audience] = await Promise.all([
      this.api.flagSet(env),
      this.session.audience ? this.api.audience(env) : null,
    ])
    return { set, audience }
  }
}
