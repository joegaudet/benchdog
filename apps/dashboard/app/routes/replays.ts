import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class ReplaysRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  /** The replays of the last 7 days. */
  async model() {
    return { replays: await this.api.replays(this.session.environment) }
  }
}
