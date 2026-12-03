import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class LogsRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  queryParams = { q: { refreshModel: true } }

  /** The last 100 log records of the last 7 days with the text, newest first. */
  async model({ q }: { q?: string }) {
    return { logs: await this.api.searchLogs(this.session.environment, q ?? ''), q: q ?? '' }
  }
}
