import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class ApprovalsRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  model() {
    return this.api.approvals(this.session.environment)
  }
}
