import Helper from '@ember/component/helper'
import { service } from '@ember/service'

import type AuthzService from '../services/authz.ts'

interface Signature {
  Args: { Positional: [routeName: string, ...models: unknown[]] }
  Return: boolean
}

/**
 * `{{#if (can-visit "invoices.show" invoice)}}`: does the route guard allow the route with its
 * models? For links and menus. The server still enforces (decision 5).
 */
export default class CanVisit extends Helper<Signature> {
  @service declare authz: AuthzService

  compute([routeName, ...models]: Signature['Args']['Positional']): boolean {
    return this.authz.canVisit(routeName, ...models)
  }
}
