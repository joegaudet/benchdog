import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { Form } from '@ember-formwright/ember'
import { Alert } from '@ember-joinery/ember'
import type { ObserveConfig } from '@benchdog-ts/core'

import { ConsoleLevelsControl, TextRowsControl } from '../components/capture-controls.gts'
import { SwitchControl, SwitchLayout } from '../components/flag-controls.gts'
import RedactRulesControl from '../components/redact-rules-control.gts'
import { PrivacySettings, validatePrivacy } from '../observe.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class PrivacyPage extends Component<{ Args: { model: { config: ObserveConfig | null } } }> {
  @service declare api: ApiService
  @service declare session: SessionService
  @tracked error = ''
  @tracked saved = false
  @tracked model = new PrivacySettings(this.args.model.config?.rules ?? {})

  save = async (m: PrivacySettings) => {
    this.error = ''
    this.saved = false
    try {
      const config = await this.api.putObserveRules(this.session.environment, m.toRules(), m.reason)
      this.model = new PrivacySettings(config.rules)
      this.saved = true
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  <template>
    <div class="bd-page-header">
      <div>
        <h1>Privacy</h1>
        <p class="bd-subtitle">The redaction rules, the replay unmask list and the capture rules of the replay in {{this.session.environment}}. The SDKs and the Collector apply the rules.</p>
      </div>
    </div>
    {{#if this.error}}
      <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
    {{/if}}
    {{#if this.saved}}
      <Alert data-test-saved as |a|><a.Description>The rules are saved. Write the Collector config again: benchdog collector-config.</a.Description></Alert>
    {{/if}}
    {{#if @model.config}}
      <section class="bd-card bd-card-padded">
        <Form @model={{this.model}} @name="privacy" @validator={{validatePrivacy}} @onSubmit={{this.save}} as |f|>
          <f.Field @for="rules" @control={{RedactRulesControl}} @label="Redaction rules" @hint="They apply in this order. A key rule matches a key, or a key that ends with . and the key." />
          <f.Field @for="salt" @label="Salt" @hint="For hash rules. Use 32 characters or more, or leave it empty and the server makes one. The browser gets it, so it is not a secret." />
          <f.Field @for="unmask" @control="textarea" @label="Replay unmask list" @hint="One selector on each line, for example [data-test-price]. Replay shows the text of these elements." />
          <fieldset class="bd-fieldset" role="group" aria-label="Capture rules" data-test-capture>
            <legend>Capture rules of the replay</legend>
            <p class="bd-muted">The replay records these only with replay consent and a sample hit. The redaction rules apply to each console message, URL, header and body before it leaves the page.</p>
            <f.Field @for="consoleLevels" @control={{ConsoleLevelsControl}} @label="Console levels" @hint="The console calls that the replay records. Clear all of them to record no console." />
            <f.Field @for="networkAllow" @control={{component TextRowsControl noun="URL" placeholder="https://shop.example/orders"}} @label="Network allow list" @hint="Headers and bodies are recorded only for these URLs. Use a URL prefix, and * for one whole path segment." />
            <f.Field @for="headers" @control={{component TextRowsControl noun="header" placeholder="content-type"}} @label="Headers to record" @hint="Only for the URLs on the allow list. Authorization, cookies and other credentials are never recorded." />
            <f.Field @for="bodies" @control={{SwitchControl}} @layout={{SwitchLayout}} @label="Record bodies" @hint="The request and response bodies of the URLs on the allow list, at most 150,000 characters each." />
          </fieldset>
          <f.Field @for="reason" @label="Reason" />
          <f.Submit>Save the rules</f.Submit>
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
