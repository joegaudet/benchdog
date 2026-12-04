import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class AlertsRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  /** `alerts` is `null` when the backend has no Observe config store. */
  async model() {
    return { alerts: await this.api.alerts(this.session.environment) }
  }
}
