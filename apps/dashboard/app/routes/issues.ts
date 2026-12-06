import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class IssuesRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  queryParams = { state: { refreshModel: true } }

  /** The issues of the last 14 days (the retention of the logs). */
  async model({ state }: { state?: string }) {
    return {
      issues: await this.api.issues(this.session.environment, state || undefined),
      state: state ?? '',
    }
  }
}
