import { LinkTo } from '@ember/routing'
import type { TOC } from '@ember/component/template-only'
import type { GridRow, LatticeCellSignature } from '@ember-lattice/ember'

import type { Issue } from '../services/api.ts'
import DataGrid from './data-grid.gts'
import type { DataColumn } from './data-grid.gts'

const time = (iso: unknown) => `${String(iso).slice(0, 10)} ${String(iso).slice(11, 16)}`
const eq = (a: unknown, b: unknown) => a === b
const issue = (row: GridRow) => row.original as Issue

/** The state as a pill with a dot. */
const StateCell: TOC<LatticeCellSignature> = <template>
  {{#let (issue @row) as |i|}}<span class="bd-pill" data-tone={{if (eq i.state "open") "on" "off"}}>{{i.state}}</span>{{/let}}
</template>

/** The error type and the message: a link to the issue page. */
const IssueCell: TOC<LatticeCellSignature> = <template>
  {{#let (issue @row) as |i|}}
    <LinkTo @route="issue" @model={{i.fingerprint}}><span class="bd-mono">{{i.type}}</span> {{i.message}}</LinkTo>
  {{/let}}
</template>

const columns: DataColumn<Issue>[] = [
  { id: 'state', header: 'State', value: i => i.state, cell: StateCell, minSize: 112 },
  { id: 'issue', header: 'Issue', value: i => `${i.type} ${i.message}`, cell: IssueCell, flex: 4, minSize: 240 },
  { id: 'events', header: 'Events', value: i => i.count, align: 'end' },
  { id: 'last-seen', header: 'Last seen', value: i => i.lastSeen, format: time, minSize: 184 },
  { id: 'releases', header: 'Releases', value: i => i.releases.map(r => r.release).join(', '), mono: true, minSize: 120 },
]

/**
 * The issues: the state, the error type and message (a link to the issue page), the number of
 * events, the last event and the releases.
 */
const IssueList: TOC<{ Element: HTMLElement; Args: { issues: Issue[] } }> = <template>
  <section class="bd-card" role="region" aria-label="Issues" ...attributes>
    <DataGrid @label="Issues" @rows={{@issues}} @columns={{columns}} @rowId={{issueId}} @maxRows={{15}} />
  </section>
</template>

function issueId(i: Issue) {
  return i.fingerprint
}

export default IssueList
