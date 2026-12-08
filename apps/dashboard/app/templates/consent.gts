import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { Form } from '@ember-formwright/ember'
import { Alert } from '@ember-joinery/ember'
import type { ObserveConfig } from '@benchdog-ts/core'

import { ConsentSettings, validateConsentSettings } from '../observe.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'
import { concat } from '@ember/helper'
import PageToolbar from '../components/page-toolbar.gts'

const MODES: ('opt-in' | 'opt-out')[] = ['opt-in', 'opt-out']

export default class ConsentPage extends Component<{ Args: { model: { config: ObserveConfig | null } } }> {
  @service declare api: ApiService
  @service declare session: SessionService
  @tracked error = ''
  @tracked saved = false
  model = new ConsentSettings(this.args.model.config?.rules ?? {})

  save = async (m: ConsentSettings) => {
    this.error = ''
    this.saved = false
    try {
      const current = (await this.api.observeConfig(this.session.environment))?.rules ?? {}
      await this.api.putObserveRules(this.session.environment, m.apply(current), m.reason)
      this.saved = true
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  <template>
    <PageToolbar @title="Consent" @sub={{concat "the consent banner of " this.session.environment " · the SDKs get it with the flag payload"}} />
    {{#if this.error}}
      <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
    {{/if}}
    {{#if this.saved}}
      <Alert data-test-saved as |a|><a.Description>The consent settings are saved.</a.Description></Alert>
    {{/if}}
    {{#if @model.config}}
      <section class="bd-card bd-card-padded bd-narrow">
        <Form @model={{this.model}} @name="consent" @validator={{validateConsentSettings}} @onSubmit={{this.save}} as |f|>
          <f.Field @for="mode" @control="select" @label="Mode" @options={{MODES}} @hint="opt-in (GDPR, UK GDPR): nothing until the user agrees. opt-out (CCPA, CPRA): analytics until the user refuses. Global Privacy Control always refuses marketing." />
          <f.Field @for="version" @label="Version" @hint="Change it when the text of the banner changes. Each user then chooses again." />
          <f.Field @for="policyUrl" @label="Privacy policy URL" @hint="Optional. The banner links to it." />
          <f.Field @for="reason" @label="Reason" />
          <f.Submit>Save the consent settings</f.Submit>
        </Form>
      </section>
    {{else}}
      <Alert data-test-no-config as |a|>
        <a.Title>This backend does not keep the Observe config</a.Title>
        <a.Description>Give createAdminApi an observeConfig store (see the guide, Observe).</a.Description>
      </Alert>
    {{/if}}
  </template>
}
