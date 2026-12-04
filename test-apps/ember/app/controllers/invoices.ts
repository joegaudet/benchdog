import Controller from '@ember/controller'

export default class InvoicesController extends Controller {
  queryParams = ['archived']
  archived = false
}
