import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

interface Params {
  service?: string
  name?: string
  errors?: boolean
  minDurationMs?: string
}

export default class TracesRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  queryParams = {
    service: { refreshModel: true },
    name: { refreshModel: true },
    errors: { refreshModel: true },
    minDurationMs: { refreshModel: true },
  }

  /** The traces of the last 7 days that match the search, and the AI models of the same days. */
  async model(params: Params) {
    const env = this.session.environment
    const min = params.minDurationMs ? Number(params.minDurationMs) : undefined
    const [traces, models] = await Promise.all([
      this.api.searchTraces(env, {
        ...(params.service ? { service: params.service } : {}),
        ...(params.name ? { name: params.name } : {}),
        ...(params.errors ? { errors: true } : {}),
        ...(min === undefined || Number.isNaN(min) ? {} : { minDurationMs: min }),
      }),
      this.api.aiUsage(env),
    ])
    return { traces, models, search: params }
  }
}
