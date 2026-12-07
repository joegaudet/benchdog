import Route from '@ember/routing/route'
import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'
import type Transition from '@ember/routing/transition'
import type { Approval } from '@benchdog-ts/core'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class ApprovalsRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService
  @service declare router: RouterService

  model() {
    return this.api.approvals(this.session.environment)
  }

  /**
   * The approvals are a queue: with no selection, the first change opens in the inspector, with
   * its reason field and its decision. After a decision, the next change opens.
   */
  redirect(approvals: Approval[], transition: Transition) {
    const first = approvals[0]
    if (first && !transition.to?.queryParams['sel'])
      void this.router.replaceWith('approvals', { queryParams: { sel: first.id } })
  }
}
