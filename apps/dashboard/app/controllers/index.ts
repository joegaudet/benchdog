import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'

import SelectionController from '../selection.ts'

export default class IndexController extends SelectionController {
  @service declare router: RouterService

  /** Opens the flag page of the selected flag. */
  open = () => {
    if (this.sel) void this.router.transitionTo('flag', this.sel)
  }
}
