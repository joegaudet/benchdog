import Helper from '@ember/component/helper'
import { service } from '@ember/service'

import type AuthzService from '../services/authz.ts'

interface Signature {
  Args: { Positional: [action: string, kind: string, id?: string] }
  Return: boolean
}

/** `{{#if (can "void" "invoice" invoice.id)}}`: does the decision of the server allow it? */
export default class Can extends Helper<Signature> {
  @service declare authz: AuthzService

  compute([action, kind, id]: Signature['Args']['Positional']): boolean {
    return this.authz.can(action, kind, id)
  }
}
