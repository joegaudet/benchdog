import Route from '@ember/routing/route'
import { service } from '@ember/service'

import { parseLogSearch } from '../code-links.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class LogsRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  queryParams = { q: { refreshModel: true } }

  /**
   * The last 100 log records of the last 7 days that match the search, newest first, and the code
   * metadata of the releases for the Code column (FR-17).
   */
  async model({ q }: { q?: string }) {
    const env = this.session.environment
    const [logs, code] = await Promise.all([
      this.api.searchLogs(env, parseLogSearch(q ?? '')),
      this.api.releaseCodes(env).catch(() => null),
    ])
    return { logs, q: q ?? '', code }
  }
}
