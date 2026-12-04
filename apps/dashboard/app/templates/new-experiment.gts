import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import { Alert } from '@ember-joinery/ember'

import MetricRowsControl from '../components/metric-rows-control.gts'
import { ExperimentDraft, validateExperiment } from '../observe.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class NewExperimentPage extends Component {
  @service declare api: ApiService
  @service declare session: SessionService
  @service declare router: RouterService
  @tracked error = ''
  model = new ExperimentDraft()

  create = async (m: ExperimentDraft) => {
    this.error = ''
    try {
      const experiment = await this.api.putExperiment(this.session.environment, m.toExperiment(), m.reason)
      this.router.transitionTo('experiment', experiment.key)
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  <template>
    <div class="bd-page-header">
      <div>
        <h1>New experiment</h1>
        <p class="bd-subtitle">Compare the variations of a flag in {{this.session.environment}}. The SDKs log the exposures.</p>
      </div>
    </div>
    {{#if this.error}}
      <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
    {{/if}}
    <section class="bd-card bd-card-padded">
      <Form @model={{this.model}} @name="new-experiment" @validator={{validateExperiment}} @onSubmit={{this.create}} as |f|>
        <f.Field @for="key" @label="Key" @placeholder="blue-button" />
        <f.Field @for="flag" @label="Flag" @placeholder="checkout-button" @hint="A flag with a variation for each arm." />
        <f.Field @for="control" @label="Control variation" @placeholder="control" />
        <f.Field @for="treatments" @label="Treatment variations" @placeholder="blue, green" @hint="Separate them with commas." />
        <f.Field @for="minimumEffect" @label="Minimum effect" @placeholder="0.02" @hint="The smallest change of the primary metric that matters, in its own unit." />
        <f.Field @for="metrics" @control={{MetricRowsControl}} @label="Metrics" @hint="The first metric is the primary metric. A harmful guardrail stops the experiment." />
        <f.Field @for="start" @control="checkbox" @label="Start now" @hint="Else the experiment is a draft." />
        <f.Field @for="reason" @label="Reason" />
        <f.Submit>Create experiment</f.Submit>
      </Form>
    </section>
  </template>
}
