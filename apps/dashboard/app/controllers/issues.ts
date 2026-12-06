import Controller from '@ember/controller'

export default class IssuesController extends Controller {
  queryParams = ['state']
  state = ''
}
