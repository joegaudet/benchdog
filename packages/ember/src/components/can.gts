import Component from '@glimmer/component'
import { service } from '@ember/service'

import type AuthzService from '../services/authz.ts'

interface Signature {
  Args: { action: string; kind: string; id?: string }
  Blocks: { default: []; else: [] }
}

/** `<Can @action="void" @kind="invoice" @id={{id}}>…<:else>…</:else></Can>` */
export default class Can extends Component<Signature> {
  @service declare authz: AuthzService

  get allowed(): boolean {
    return this.authz.can(this.args.action, this.args.kind, this.args.id)
  }

  <template>
    {{#if this.allowed}}{{yield}}{{else}}{{yield to="else"}}{{/if}}
  </template>
}
