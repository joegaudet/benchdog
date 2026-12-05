import Controller from '@ember/controller'
import { tracked } from '@glimmer/tracking'

/**
 * The query parameters of the trace page: `span`, the selected span (FR-16 of the Replay
 * Inspector PRD), and `view`, the view of the trace (FR-2 to FR-4 of the code links PRD).
 */
export default class TraceController extends Controller {
  queryParams = ['span', 'view', 'from', 'to']
  @tracked span = ''
  @tracked view = ''
  /** The zoom window of the flame graph, in ms. 0 and 0: the whole trace. */
  @tracked from = 0
  @tracked to = 0
}
