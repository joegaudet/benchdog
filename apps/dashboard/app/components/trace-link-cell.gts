import Component from '@glimmer/component'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import { service } from '@ember/service'
import type { LatticeCellSignature } from '@ember-lattice/ember'

import type { ReplayRow } from '../replay-index.ts'
import type ReplayTracesService from '../services/replay-traces.ts'

/** Why "Open trace" is off (FR-16). */
export const NOT_KEPT = 'The trace is not kept (sampling or retention)'

/**
 * "Open trace" of an inspector row with a trace id (FR-16): a link to the trace page at the span
 * of the row. When the backend did not keep the trace, the action is off, and its tooltip says why.
 */
export default class TraceLinkCell extends Component<LatticeCellSignature> {
  @service('replay-traces') declare traces: ReplayTracesService

  get row() {
    return this.args.row.original as ReplayRow
  }

  get start() {
    const payload = this.row.payload as { start?: number } | undefined
    return payload?.start ?? Date.now()
  }

  get kept() {
    return this.row.traceId ? this.traces.isKept(this.row.traceId, this.start) : false
  }

  <template>
    {{#if this.row.traceId}}
      {{#if this.kept}}
        <LinkTo @route="trace" @model={{this.row.traceId}} @query={{hash span=this.row.spanId}} class="bd-trace-link" aria-label="Open the trace of {{this.row.text}}" data-test-open-trace>Open trace</LinkTo>
      {{else}}
        <button type="button" class="bd-trace-link" aria-disabled="true" title={{NOT_KEPT}} aria-label="Open trace: {{NOT_KEPT}}" data-test-open-trace-off>Open trace</button>
      {{/if}}
    {{/if}}
  </template>
}
