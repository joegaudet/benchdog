import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type SegmentsController from '../controllers/segments.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class SegmentsRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  async model() {
    const env = this.session.environment
    const [{ set }, audience] = await Promise.all([
      this.api.flagSet(env),
      // The audience is optional: without it, an actor list takes each id as it is.
      this.session.audience ? this.api.audience(env).catch(() => null) : null,
    ])
    return { set, audience }
  }

  /** The link opens the form one time. A later visit must not open it again. */
  resetController(controller: SegmentsController, isExiting: boolean) {
    if (isExiting) controller.new = null
  }
}
