import Controller from '@ember/controller'
import { tracked } from '@glimmer/tracking'

/** The search text and the range of the traces list (FR-10). */
export default class TracesController extends Controller {
  queryParams = ['q', 'range']
  @tracked q = ''
  @tracked range = '24h'
}
