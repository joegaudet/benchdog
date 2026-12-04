import Controller from '@ember/controller'
import { tracked } from '@glimmer/tracking'

/** The query parameter of the trace page: `span`, the selected span (FR-16). */
export default class TraceController extends Controller {
  queryParams = ['span']
  @tracked span = ''
}
