import Controller from '@ember/controller'
import { tracked } from '@glimmer/tracking'

/**
 * The Flags page: the query parameters keep the text query (`q`) and the chip (`chip`, FR-12 of
 * the console workspace PRD), so a saved view of the sidebar is a link.
 */
export default class IndexController extends Controller {
  queryParams = ['q', 'chip']
  @tracked q = ''
  @tracked chip = ''

  setQuery = (q: string) => {
    this.q = q
  }

  setChip = (chip: string) => {
    this.chip = chip
  }
}
