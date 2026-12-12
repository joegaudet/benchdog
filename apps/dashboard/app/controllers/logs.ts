import SelectionController from '../selection.ts'

/** The search text and the selected record of the Logs page (FR-17). */
export default class LogsController extends SelectionController {
  queryParams = ['q', 'sel']
  q = ''
}
