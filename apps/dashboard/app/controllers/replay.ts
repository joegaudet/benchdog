import Controller from '@ember/controller'
import { action } from '@ember/object'
import { tracked } from '@glimmer/tracking'

/**
 * The query parameters of the replay page (FR-5): `t` (seconds of replay time), `tab`, `row` (a
 * span id or an error row id) and `at` (an ISO time: the page opens 5 s before it).
 */
export default class ReplayController extends Controller {
  queryParams = ['t', 'tab', 'row', 'at']
  @tracked t = ''
  @tracked tab = ''
  @tracked row = ''
  @tracked at = ''

  @action select(target: { rowId?: string; tab?: string }) {
    if (target.tab !== undefined) this.tab = target.tab
    if (target.rowId !== undefined) this.row = target.rowId
  }
}
