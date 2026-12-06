import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class EventsSchemaRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  async model() {
    return { config: await this.api.observeConfig(this.session.environment) }
  }
}
