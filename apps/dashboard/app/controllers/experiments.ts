import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'

import SelectionController from '../selection.ts'

export default class ExperimentsController extends SelectionController {
  @service declare router: RouterService

  /** Opens the experiment page of the selected experiment. */
  open = () => {
    if (this.sel) void this.router.transitionTo('experiment', this.sel)
  }
}
