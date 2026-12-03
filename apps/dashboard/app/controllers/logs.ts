import Controller from '@ember/controller'

export default class LogsController extends Controller {
  queryParams = ['q']
  q = ''
}
