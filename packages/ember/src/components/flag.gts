import Component from '@glimmer/component'
import { service } from '@ember/service'
import type { BooleanKey } from '@benchdog-ts/client'

import type { AppFlags } from '../registry.ts'
import type BenchdogService from '../services/benchdog.ts'

interface Signature {
  Args: { key: BooleanKey<AppFlags> }
  Blocks: { default: []; off: [] }
}

/**
 * Shows its block when a boolean flag is on, and its `<:off>` block when it is off:
 *
 * ```gts
 * <Flag @key="new-checkout">
 *   <:default><NewCheckout /></:default>
 *   <:off><OldCheckout /></:off>
 * </Flag>
 * ```
 *
 * With no `<:off>` block, put the content straight inside:
 *
 * ```gts
 * <Flag @key="new-checkout"><NewCheckout /></Flag>
 * ```
 */
export default class Flag extends Component<Signature> {
  @service declare benchdog: BenchdogService

  get on(): boolean {
    return this.benchdog.enabled(this.args.key)
  }

  <template>
    {{#if this.on}}
      {{yield}}
    {{else if (has-block "off")}}
      {{yield to="off"}}
    {{/if}}
  </template>
}
