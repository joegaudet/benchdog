import Component from '@glimmer/component'
import type { EventCount, EventsFile, RejectCount } from '@benchdog-ts/core'

import DataGrid from './data-grid.gts'
import type { DataColumn } from './data-grid.gts'

interface EventRow {
  name: string
  count: number
  schema: string
}

const eventColumns: DataColumn<EventRow>[] = [
  { id: 'name', header: 'Name', value: r => r.name, mono: true, flex: 2, minSize: 160 },
  { id: 'count', header: 'Count', value: r => r.count, align: 'end' },
  { id: 'schema', header: 'Schema', value: r => r.schema, minSize: 128 },
]

const rejectColumns: DataColumn<RejectCount>[] = [
  { id: 'name', header: 'Name', value: r => r.name, mono: true, flex: 2, minSize: 160 },
  { id: 'reason', header: 'Reason', value: r => r.reason, mono: true, flex: 2, minSize: 160 },
  { id: 'count', header: 'Count', value: r => r.count, align: 'end' },
]

interface Signature {
  Element: HTMLDivElement
  Args: {
    /** The counts of each event name in each bucket. */
    counts: EventCount[]
    rejects: RejectCount[]
    /** The events file, or `null` when none is uploaded. */
    events: EventsFile | null
  }
}

/**
 * The events of a time range: the count of each name, if the events file has the name, and the
 * events that the ingest rejected, with the reason.
 */
export default class EventsSummary extends Component<Signature> {
  get rows(): EventRow[] {
    const totals = new Map<string, number>()
    for (const c of this.args.counts) totals.set(c.name, (totals.get(c.name) ?? 0) + c.count)
    for (const name of Object.keys(this.args.events?.events ?? {})) {
      if (!totals.has(name)) totals.set(name, 0)
    }
    const known = this.args.events?.events ?? null
    return [...totals.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, count]) => ({
        name,
        count,
        schema: known === null ? 'No events file' : Object.hasOwn(known, name) ? 'In the file' : 'Not in the file',
      }))
  }

  <template>
    <div class="bd-events-summary" role="region" aria-label="Event summary" ...attributes>
      <section class="bd-card" aria-labelledby="bd-events-title">
        <div class="bd-card-head"><h2 id="bd-events-title">Events</h2></div>
        {{#if this.rows.length}}
          <DataGrid @label="Events" @rows={{this.rows}} @columns={{eventColumns}} @maxRows={{15}} />
        {{else}}
          <p class="bd-card-padded bd-muted">No events in this time. Send one with track().</p>
        {{/if}}
      </section>
      <section class="bd-card" aria-labelledby="bd-rejects-title">
        <div class="bd-card-head">
          <h2 id="bd-rejects-title">Rejected events</h2>
          <p class="bd-subtitle">The events that do not match the events file. They are not in the counts.</p>
        </div>
        {{#if @rejects.length}}
          <DataGrid @label="Rejected events" @rows={{@rejects}} @columns={{rejectColumns}} />
        {{else}}
          <p class="bd-card-padded bd-muted">No rejected events.</p>
        {{/if}}
      </section>
    </div>
  </template>
}
