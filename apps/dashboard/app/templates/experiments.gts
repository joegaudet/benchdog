import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'
import { Alert } from '@ember-joinery/ember'
import type { Experiment } from '@benchdog-ts/core'

import DataGrid from '../components/data-grid.gts'

const flag = (e: Experiment) => e.flag
const primary = (e: Experiment) => e.primary.id
const status = (e: Experiment) => e.status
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
        <DataGrid @label="Experiments" @rows={{@model.experiments}} @rowId={{experimentKey}} as |g|>
          {{! The key of the experiment: a link to its page. }}
          <g.Column @id="experiment" @label="Experiment" @value={{experimentKey}} @sortable={{true}} @flex={{2}} @minSize={{176}}>
            <:cell as |c|><LinkTo @route="experiment" @model={{c.data.key}} class="bd-mono">{{c.data.key}}</LinkTo></:cell>
          </g.Column>
          <g.Column @id="flag" @label="Flag" @value={{flag}} @sortable={{true}} @flex={{2}} @minSize={{144}} @cellKind="cheap">
            <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
          </g.Column>
          <g.Column @id="primary" @label="Primary metric" @value={{primary}} @sortable={{true}} @flex={{2}} @minSize={{144}} @cellKind="cheap">
            <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
          </g.Column>
          <g.Column @id="status" @label="Status" @value={{status}} @sortable={{true}} />
        </DataGrid>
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
