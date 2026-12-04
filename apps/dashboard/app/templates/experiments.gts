import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'
import { Alert } from '@ember-joinery/ember'
import type { Experiment } from '@benchdog-ts/core'
import type { GridRow, LatticeCellSignature } from '@ember-lattice/ember'

import DataGrid from '../components/data-grid.gts'
import type { DataColumn } from '../components/data-grid.gts'

const experiment = (row: GridRow) => row.original as Experiment

/** The key of the experiment: a link to its page. */
const ExperimentCell: TOC<LatticeCellSignature> = <template>
  {{#let (experiment @row) as |e|}}<LinkTo @route="experiment" @model={{e.key}} class="bd-mono">{{e.key}}</LinkTo>{{/let}}
</template>

const columns: DataColumn<Experiment>[] = [
  { id: 'experiment', header: 'Experiment', value: e => e.key, cell: ExperimentCell, flex: 2, minSize: 176 },
  { id: 'flag', header: 'Flag', value: e => e.flag, mono: true, flex: 2, minSize: 144 },
  { id: 'primary', header: 'Primary metric', value: e => e.primary.id, mono: true, flex: 2, minSize: 144 },
  { id: 'status', header: 'Status', value: e => e.status },
]
const experimentKey = (e: Experiment) => e.key

const ExperimentsPage: TOC<{ Args: { model: { experiments: Experiment[] | null } } }> = <template>
  <div class="bd-page-header">
    <div>
      <h1>Experiments</h1>
      <p class="bd-subtitle">A variant flag, a primary metric and guardrails. The results are valid at each look.</p>
    </div>
    {{#if @model.experiments}}
      <LinkTo @route="new-experiment" class="bd-button-link">New experiment</LinkTo>
    {{/if}}
  </div>
  {{#if @model.experiments}}
    {{#if @model.experiments.length}}
      <section class="bd-card">
        <DataGrid @label="Experiments" @rows={{@model.experiments}} @columns={{columns}} @rowId={{experimentKey}} />
      </section>
    {{else}}
      <p class="bd-muted" data-test-no-experiments>No experiments yet.</p>
    {{/if}}
  {{else}}
    <Alert data-test-no-config as |a|>
      <a.Title>This backend does not keep the Observe config</a.Title>
      <a.Description>Give createAdminApi an observeConfig store (see the guide, Observe).</a.Description>
    </Alert>
  {{/if}}
</template>

export default ExperimentsPage
