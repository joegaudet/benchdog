import Route from '@ember/routing/route'
import { requireFlag } from '@benchdog-ts/ember'

export default class CheckoutRoute extends Route {
  async beforeModel() {
    await requireFlag(this, 'new-checkout', 'index')
  }
}
