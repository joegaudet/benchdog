import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { service } from '@ember/service'

import type { ReplayRow } from '../replay-index.ts'
import type ReplayTracesService from '../services/replay-traces.ts'
import type { DataCellSignature } from './data-grid.gts'

/** Why "Open trace" is off (FR-16). */
export const NOT_KEPT = 'The trace is not kept (sampling or retention)'

/**
 * "Open trace" of an inspector row with a trace id (FR-16, FR-18): it opens the trace in the
 * panel beside the replay, at the span of the row, and the replay stays. The panel has the link
 * to the trace page. When the backend did not keep the trace, the action is off, and its tooltip
 * says why.
 */
export default class TraceLinkCell extends Component<DataCellSignature<ReplayRow>> {
  @service('replay-traces') declare traces: ReplayTracesService

  get row() {
    return this.args.row
  }

  get start() {
    const payload = this.row.payload as { start?: number } | undefined
    return payload?.start ?? Date.now()
  }

  open = (event: Event) => {
    // The row activates on a click too: "Open trace" does not also seek the player.
    event.stopPropagation()
    if (this.row.traceId) this.traces.open(this.row.traceId, this.row.spanId ?? '')
  }

  /** Why a document has no trace (FR-8 of the code links PRD), or `''`. */
  get noTrace(): string {
    const payload = this.row.payload as { noTrace?: string } | undefined
    return this.row.traceId ? '' : (payload?.noTrace ?? '')
  }

  get kept() {
    return this.row.traceId ? this.traces.isKept(this.row.traceId, this.start) : false
  }

  <template>
    {{#if this.row.traceId}}
      {{#if this.kept}}
        <button type="button" class="bd-trace-link" aria-label="Open trace: {{this.row.text}}" data-test-open-trace {{on "click" this.open}}>Open trace</button>
      {{else}}
        <button type="button" class="bd-trace-link" aria-disabled="true" title={{NOT_KEPT}} aria-label="Open trace: {{NOT_KEPT}}" data-test-open-trace-off><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m5.6 5.6 12.8 12.8" /></svg>Open trace</button>
      {{/if}}
    {{else if this.noTrace}}
      <span class="bd-muted bd-no-trace" data-test-no-trace>No trace: {{this.noTrace}}</span>
    {{/if}}
  </template>
}
