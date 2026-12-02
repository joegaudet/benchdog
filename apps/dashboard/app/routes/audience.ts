import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class AudienceRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  /** `null` when the backend does not have the audience API. */
  async model() {
    return this.session.audience ? this.api.audience(this.session.environment) : null
  }
}
