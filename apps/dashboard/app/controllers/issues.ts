import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'

import SelectionController from '../selection.ts'

export default class IssuesController extends SelectionController {
  @service declare router: RouterService

  queryParams = ['state', 'sel']
  state = ''

  /** Opens the issue page of the selected issue. */
  open = () => {
    if (this.sel) void this.router.transitionTo('issue', this.sel)
  }
}
