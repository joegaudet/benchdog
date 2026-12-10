import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class IssuesRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  /**
   * The issues of the last 14 days (the retention of the logs), in each state: the page filters
   * them in the browser (FR-12 of the console workspace PRD). Each issue has the error records of
   * the last 24 hours, for the sparkline (FR-5 of the console API data PRD).
   */
  async model() {
    return { issues: await this.api.issues(this.session.environment, undefined, true) }
  }
}
