import Route from '@ember/routing/route'
import { requires } from '@benchdog-ts/ember/authz'

@requires([
  { action: 'read', kind: 'invoice' },
  { action: 'read-archived', kind: 'invoice', when: (_, qp) => String(qp.archived) === 'true' },
])
export default class InvoicesRoute extends Route {
  queryParams = { archived: { refreshModel: false } }
}
