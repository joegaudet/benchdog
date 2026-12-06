import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'
import type { ReplaySummary } from '@benchdog-ts/core'
import type { GridRow, LatticeCellSignature } from '@ember-lattice/ember'

import DataGrid from '../components/data-grid.gts'
import type { DataColumn } from '../components/data-grid.gts'

const time = (iso: unknown) => `${String(iso).slice(0, 10)} ${String(iso).slice(11, 19)}`
const who = (r: ReplaySummary) => r.userId || r.anonymousId || 'anonymous'
const replay = (row: GridRow) => row.original as ReplaySummary

/** The ID of the replay: a link to the player. */
const ReplayCell: TOC<LatticeCellSignature> = <template>
  {{#let (replay @row) as |r|}}<LinkTo @route="replay" @model={{r.replayId}} class="bd-mono">{{r.replayId}}</LinkTo>{{/let}}
</template>

const columns: DataColumn<ReplaySummary>[] = [
  { id: 'replay', header: 'Replay', value: r => r.replayId, cell: ReplayCell, flex: 2, minSize: 160 },
  { id: 'person', header: 'Person', value: who, mono: true, flex: 2, minSize: 128 },
  { id: 'chunks', header: 'Chunks', value: r => r.chunks, align: 'end', minSize: 80 },
  { id: 'start', header: 'Start', value: r => r.start, format: time, minSize: 200 },
]
const replayId = (r: ReplaySummary) => r.replayId

const ReplaysPage: TOC<{ Args: { model: { replays: ReplaySummary[] } } }> = <template>
  <div class="bd-page-header">
    <div>
      <h1>Replays</h1>
      <p class="bd-subtitle">The session replays of the last 7 days. A page records only with replay consent and a sample hit, and it masks all text and inputs except the unmask list.</p>
    </div>
  </div>
  {{#if @model.replays.length}}
    <section class="bd-card">
      <DataGrid @label="Replays" @rows={{@model.replays}} @columns={{columns}} @rowId={{replayId}} @maxRows={{15}} />
    </section>
  {{else}}
    <p class="bd-muted" data-test-no-replays>No replays.</p>
  {{/if}}
</template>

export default ReplaysPage
