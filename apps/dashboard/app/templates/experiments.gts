import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'
import { Alert } from '@ember-joinery/ember'
import type { Experiment } from '@benchdog-ts/core'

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
        <table class="bd-table" aria-label="Experiments">
          <thead><tr><th scope="col">Experiment</th><th scope="col">Flag</th><th scope="col">Primary metric</th><th scope="col">Status</th></tr></thead>
          <tbody>
            {{#each @model.experiments as |e|}}
              <tr>
                <td><LinkTo @route="experiment" @model={{e.key}} class="bd-mono">{{e.key}}</LinkTo></td>
                <td class="bd-mono">{{e.flag}}</td>
                <td class="bd-mono">{{e.primary.id}}</td>
                <td>{{e.status}}</td>
              </tr>
            {{/each}}
          </tbody>
        </table>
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
