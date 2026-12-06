import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class ReplayRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  async model({ replay_id }: { replay_id: string }) {
    return this.api.replay(this.session.environment, replay_id)
  }
}
