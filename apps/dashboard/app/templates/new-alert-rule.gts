import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import { Alert } from '@ember-joinery/ember'

import AlertConditionsControl from '../components/alert-conditions-control.gts'
import { AlertRuleDraft, validateAlertRule } from '../observe.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class NewAlertRulePage extends Component {
  @service declare api: ApiService
  @service declare session: SessionService
  @service declare router: RouterService
  @tracked error = ''
  model = new AlertRuleDraft()

  save = async (m: AlertRuleDraft) => {
    this.error = ''
    try {
      await this.api.putAlertRule(this.session.environment, m.toRule(), m.reason)
      this.router.transitionTo('alerts')
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  <template>
    <div class="bd-page-header">
      <div>
        <h1>New alert rule</h1>
        <p class="bd-subtitle">The rule sends an alert when one of its conditions holds in {{this.session.environment}}.</p>
      </div>
    </div>
    {{#if this.error}}
      <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
    {{/if}}
    <section class="bd-card bd-card-padded bd-narrow">
      <Form @model={{this.model}} @name="new-alert-rule" @validator={{validateAlertRule}} @onSubmit={{this.save}} as |f|>
        <f.Field @for="id" @label="Id" @placeholder="checkout-errors" />
        <f.Field @for="name" @label="Name" @hint="The alert shows it." />
        <f.Field @for="conditions" @control={{AlertConditionsControl}} @label="Conditions" @hint="One of them is enough." />
        <f.Field @for="windowMinutes" @label="Window (minutes)" @hint="The time of the metrics and of a new issue." />
        <f.Field @for="channels" @label="Channels" @placeholder="ops, mail" @hint="The channel ids, separated by commas." />
        <f.Field @for="enabled" @control="checkbox" @label="On" />
        <f.Field @for="reason" @label="Reason" />
        <f.Submit>Save the rule</f.Submit>
      </Form>
    </section>
  </template>
}
