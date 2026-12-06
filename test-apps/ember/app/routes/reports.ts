import Route from '@ember/routing/route'
import { requires } from '@benchdog-ts/ember/authz'

@requires({
  action: 'read',
  kind: 'report',
  idFromModel: model => (model as { id: string }).id,
})
export default class ReportRoute extends Route {
  model(params: { report_id: string }) {
    return { id: params.report_id }
  }
}
