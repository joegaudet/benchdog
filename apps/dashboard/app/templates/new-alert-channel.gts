import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import { Alert, Button } from '@ember-joinery/ember'

import { AlertChannelDraft, validateAlertChannel, validateChannelTarget } from '../observe.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

const KINDS: ('webhook' | 'slack' | 'email')[] = ['webhook', 'slack', 'email']

export default class NewAlertChannelPage extends Component {
  @service declare api: ApiService
  @service declare session: SessionService
  @service declare router: RouterService
  @tracked error = ''
  @tracked tested = ''
  model = new AlertChannelDraft()

  save = async (m: AlertChannelDraft) => {
    this.error = ''
    try {
      await this.api.putAlertChannel(this.session.environment, m.id.trim(), m.toChannel(), m.reason)
      this.router.transitionTo('alerts')
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  /** Sends a test alert to the target of the form, before the save. */
  sendTest = async () => {
    this.error = ''
    this.tested = ''
    const problems = Object.values(validateChannelTarget(this.model)).flat()
    if (problems.length) {
      this.error = problems.join(' ')
      return
    }
    try {
      await this.api.testAlert(this.session.environment, this.model.toChannel())
      this.tested = 'The test alert is sent. Check the channel.'
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  <template>
    <div class="bd-page-header">
      <div>
        <h1>New alert channel</h1>
        <p class="bd-subtitle">Where the alerts of {{this.session.environment}} go. A webhook gets a signing key (x-benchdog-signature).</p>
      </div>
    </div>
    {{#if this.error}}
      <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
    {{/if}}
    {{#if this.tested}}
      <Alert data-test-tested as |a|><a.Description>{{this.tested}}</a.Description></Alert>
    {{/if}}
    <section class="bd-card bd-card-padded bd-narrow">
      <Form @model={{this.model}} @name="new-alert-channel" @validator={{validateAlertChannel}} @onSubmit={{this.save}} as |f|>
        <f.Field @for="id" @label="Id" @placeholder="ops" />
        <f.Field @for="name" @label="Name" />
        <f.Field @for="kind" @control="select" @label="Kind" @options={{KINDS}} />
        <f.Field @for="target" @label="Target" @hint="The Slack incoming webhook URL, the webhook URL, or the email address." />
        <f.Field @for="reason" @label="Reason" />
        <div class="bd-form-actions">
          <Button @variant="outline" {{on "click" this.sendTest}}>Send a test</Button>
          <f.Submit>Save the channel</f.Submit>
        </div>
      </Form>
    </section>
  </template>
}
