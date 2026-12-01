import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class ApplicationRoute extends Route {
  @service declare session: SessionService
  @service declare api: ApiService

  async model() {
    if (this.api.demoRequested) await this.api.startDemo()
    await this.session.load()
  }
}
