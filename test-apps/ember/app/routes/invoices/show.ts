import Route from '@ember/routing/route'
import { requires } from '@benchdog-ts/ember/authz'

@requires({ action: 'read', kind: 'invoice', id: 'invoice_id' })
export default class InvoiceRoute extends Route {
  model(params: { invoice_id: string }) {
    return { id: params.invoice_id }
  }
}
