import Route from '@ember/routing/route'
import { service } from '@ember/service'

import { parseTraceSearch } from '../observe.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

interface Params {
  q?: string
  range?: string
}

/** The hours of each range button. */
export const RANGE_HOURS: Record<string, number> = { '1h': 1, '24h': 24, '7d': 24 * 7 }

export default class TracesRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  queryParams = {
    q: { refreshModel: true },
    range: { refreshModel: true },
  }

  /**
   * The traces of the range that match the search, the facets of the same search, and the AI
   * models of the last 7 days. A search with an error gives the traces with no filter; the form
   * shows the error.
   */
  async model(params: Params) {
    const env = this.session.environment
    const hours = RANGE_HOURS[params.range ?? ''] ?? 24
    const { query, errors } = parseTraceSearch(params.q ?? '')
    const [{ traces, facets }, models] = await Promise.all([
      this.api.searchTraces(env, errors.length ? {} : query, hours),
      this.api.aiUsage(env),
    ])
    return { traces, facets, models, q: params.q ?? '' }
  }
}
