import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class ExperimentsRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  /** `experiments` is `null` when the backend has no Observe config store. */
  async model() {
    const config = await this.api.observeConfig(this.session.environment)
    return { experiments: config ? config.experiments : null }
  }
}
