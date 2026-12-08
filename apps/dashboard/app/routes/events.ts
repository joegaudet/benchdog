import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

const DAY = 86_400_000

export default class EventsRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  /** The events of the last 7 days, from `from`. `observe` is false when the backend has no Observe routes. */
  async model() {
    const env = this.session.environment
    if (!this.session.observe)
      return { observe: false, counts: [], rejects: [], config: null, from: '' }
    const to = new Date(Math.ceil(Date.now() / DAY) * DAY).toISOString()
    const from = new Date(Date.parse(to) - 7 * DAY).toISOString()
    const [counts, rejects, config] = await Promise.all([
      this.api.eventCounts(env, from, to),
      this.api.rejectCounts(env, from, to),
      this.api.observeConfig(env),
    ])
    return { observe: true, counts, rejects, config, from }
  }
}
