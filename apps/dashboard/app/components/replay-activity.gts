import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { Input } from '@ember-joinery/ember'

import DataGrid from './data-grid.gts'
import TraceLinkCell from './trace-link-cell.gts'
import type { DataColumn } from './data-grid.gts'
import Segmented from './segmented.gts'
import { currentIndex, rowTone } from '../replay-panels.ts'
import type { PanelArgs } from '../replay-panels.ts'
import { clockText } from '../replay-index.ts'
import type { ReplayRow } from '../replay-index.ts'

const KINDS = [
  { value: 'all', label: 'All' },
  { value: 'clicks', label: 'Clicks' },
  { value: 'pages', label: 'Pages' },
  { value: 'state', label: 'State' },
  { value: 'flags', label: 'Flags' },
]

const KIND_OF: Record<string, (r: ReplayRow) => boolean> = {
  all: () => true,
  clicks: r => r.kind === 'click' || r.kind === 'input' || r.kind === 'signal',
  pages: r => r.kind === 'navigation' || r.kind === 'visibility',
  state: r => r.kind === 'state',
  flags: r => r.kind === 'flag',
}

export const activityColumns: DataColumn<ReplayRow>[] = [
  { id: 'time', header: 'Time', value: r => r.time, format: v => clockText(Number(v)), mono: true, minSize: 96, sort: false },
  { id: 'event', header: 'Event', value: r => r.text, flex: 4, minSize: 200, sort: false },
  { id: 'trace', header: 'Trace', value: r => r.traceId ?? '', cell: TraceLinkCell, minSize: 104, sort: false },
]

const rowId = (r: ReplayRow) => r.id

/** The Activity tab (FR-6): one list of all events, with a text search and kind filters. */
export default class ReplayActivity extends Component<{ Args: PanelArgs }> {
  @tracked query = ''
  @tracked kind = 'all'

  get rows(): ReplayRow[] {
    const q = this.query.trim().toLowerCase()
    const keep = KIND_OF[this.kind] ?? KIND_OF.all!
    return this.args.clock.index.activity.filter(
      r => keep(r) && (!q || r.text.toLowerCase().includes(q)),
    )
  }

  get tone() {
    return rowTone(this.rows, this.args.clock.time, this.args.selected)
  }

  get follow() {
    return this.args.follow ? currentIndex(this.rows, this.args.clock.time) : null
  }

  search = (event: Event) => (this.query = (event.target as HTMLInputElement).value)
  setKind = (kind: string) => (this.kind = kind)
  activate = (id: string) => {
    const row = this.rows.find(r => r.id === id)
    if (row) this.args.onSelect(row)
  }

  <template>
    <div class="bd-inspector-tools">
      <Input type="search" placeholder="Search activity" aria-label="Search activity" value={{this.query}} {{on "input" this.search}} />
      <Segmented aria-label="Kinds" @value={{this.kind}} @options={{KINDS}} @onChange={{this.setKind}} />
    </div>
    {{#if this.rows.length}}
      <DataGrid
        @label="Activity"
        @rows={{this.rows}}
        @columns={{activityColumns}}
        @rowId={{rowId}}
        @maxRows={{14}}
        @fill={{true}}
        @rowTone={{this.tone}}
        @followIndex={{this.follow}}
        @onRowActivate={{this.activate}}
        @onUserScroll={{@onUserScroll}}
      />
    {{else}}
      <p class="bd-inspector-note" data-test-empty>No activity matches.</p>
    {{/if}}
  </template>
}
