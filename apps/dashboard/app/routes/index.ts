import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class IndexRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  async model() {
    const { set } = await this.api.flagSet(this.session.environment)
    return Object.values(set.flags).sort((a, b) => a.key.localeCompare(b.key))
  }
}
