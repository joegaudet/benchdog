import Controller from '@ember/controller'
import { tracked } from '@glimmer/tracking'

/**
 * The query parameters of the trace page: `span`, the selected span (FR-16 of the Replay
 * Inspector PRD), and `view`, the view of the trace (FR-2 to FR-4 of the code links PRD).
 */
export default class TraceController extends Controller {
  queryParams = ['span', 'view']
  @tracked span = ''
  @tracked view = ''
}
