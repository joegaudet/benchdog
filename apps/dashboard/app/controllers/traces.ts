import Controller from '@ember/controller'

export default class TracesController extends Controller {
  queryParams = ['service', 'name', 'errors', 'minDurationMs']
  service = ''
  name = ''
  errors = false
  minDurationMs = ''
}
