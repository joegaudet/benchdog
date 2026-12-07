import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class TraceRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  /** The spans of the trace, and its logs in the day around its start. */
  async model({ trace_id }: { trace_id: string }) {
    const env = this.session.environment
    const { spans, releases, codeHosts, truncated } = await this.api.traceDetail(env, trace_id)
    const logs = spans[0] ? await this.api.traceLogs(env, trace_id, spans[0].timestamp) : []
    return { traceId: trace_id, spans, logs, releases, codeHosts, truncated }
  }
}
