import Controller from '@ember/controller'
import { tracked } from '@glimmer/tracking'

/** The query parameters of the Code page (FR-18): the file, the selected line and the days. */
export default class CodeController extends Controller {
  queryParams = ['file', 'line', 'days']
  @tracked file = ''
  @tracked line = ''
  @tracked days = '7'
}
