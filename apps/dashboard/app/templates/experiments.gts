import type { TOC } from '@ember/component/template-only'
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import type Owner from '@ember/owner'
import { LinkTo } from '@ember/routing'
import { waitForPromise } from '@ember/test-waiters'
import { Alert } from '@ember-joinery/ember'
import type { Experiment } from '@benchdog-ts/core'

import ExperimentList from '../components/experiment-list.gts'
import ExperimentResults from '../components/experiment-results.gts'
import ListInspector from '../components/list-inspector.gts'
import type ExperimentsController from '../controllers/experiments.ts'
import type ApiService from '../services/api.ts'
import type { ExperimentResults as Results } from '../services/api.ts'
import type SessionService from '../services/session.ts'

const keys = (experiments: Experiment[] | null) => (experiments ?? []).map(e => e.key)
const find = (experiments: Experiment[] | null, key: string) => experiments?.find(e => e.key === key)
const list = (items: string[]) => items.join(', ')
const one = (key: string) => [key]

/**
 * The results of one experiment. The row does not have them, so they need a request (console
 * PRD, NFR-3). An `{{#each}}` on the key makes a new one for each selection.
 */
class SelectedResults extends Component<{ Args: { key: string } }> {
  @service declare api: ApiService
  @service declare session: SessionService
  @tracked results: Results | null = null
  @tracked error = ''

  constructor(owner: Owner, args: { key: string }) {
    super(owner, args)
    void waitForPromise(
      this.api.experimentResults(this.session.environment, args.key).then(
        results => (this.results = results),
        (e: unknown) => (this.error = e instanceof Error ? e.message : String(e)),
      ),
    )
  }

  <template>
    {{#if this.results}}
      <ExperimentResults @results={{this.results}} />
    {{else if this.error}}
      <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
    {{else}}
      <p class="bd-muted">Loading the results…</p>
    {{/if}}
  </template>
}

/**
 * The experiments, with the selected experiment and its results in the inspector (the console
 * workspace PRD, FR-1 to FR-3). The experiment page shows the results at full width.
 */
const ExperimentsPage: TOC<{
  Args: { model: { experiments: Experiment[] | null }; controller: ExperimentsController }
}> = <template>
  <ListInspector
    @label="Experiment"
    @selected={{@controller.sel}}
    @ids={{keys @model.experiments}}
    @onSelect={{@controller.select}}
    @onClose={{@controller.close}}
    @onOpen={{@controller.open}}
  >
    <:list>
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
          <ExperimentList @experiments={{@model.experiments}} @selected={{@controller.sel}} @onSelect={{@controller.select}} />
        {{else}}
          <p class="bd-muted" data-test-no-experiments>No experiments yet.</p>
        {{/if}}
      {{else}}
        <Alert data-test-no-config as |a|>
          <a.Title>This backend does not keep the Observe config</a.Title>
          <a.Description>Give createAdminApi an observeConfig store (see the guide, Observe).</a.Description>
        </Alert>
      {{/if}}
    </:list>
    <:pane as |pane|>
      {{#let (find @model.experiments @controller.sel) as |experiment|}}
        {{#if experiment}}
          <pane.Header>
            <pane.Title class="bd-mono">{{experiment.key}}</pane.Title>
          </pane.Header>
          <pane.Body class="bd-inspector-body">
            <dl class="bd-kv" data-test-experiment-facts>
              <dt>Status</dt><dd>{{experiment.status}}</dd>
              <dt>Flag</dt><dd class="bd-mono">{{experiment.flag}}</dd>
              <dt>Control</dt><dd class="bd-mono">{{experiment.control}}</dd>
              <dt>Treatments</dt><dd class="bd-mono">{{list experiment.treatments}}</dd>
              <dt>Primary metric</dt><dd class="bd-mono">{{experiment.primary.id}}</dd>
            </dl>
            {{#if experiment.stoppedReason}}
              <p data-test-stopped>{{experiment.stoppedReason}}</p>
            {{/if}}
            {{#each (one experiment.key) key="@identity" as |key|}}
              <SelectedResults @key={{key}} />
            {{/each}}
            <LinkTo @route="experiment" @model={{experiment.key}} class="bd-button-link">Open the experiment page</LinkTo>
          </pane.Body>
        {{else}}
          <pane.Header><pane.Title>Experiment</pane.Title></pane.Header>
          <pane.Body><p class="bd-muted" data-test-no-selection>This experiment is not in the list.</p></pane.Body>
        {{/if}}
      {{/let}}
    </:pane>
  </ListInspector>
</template>

export default ExperimentsPage
