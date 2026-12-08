import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { Form } from '@ember-formwright/ember'
import { Alert } from '@ember-joinery/ember'
import { concat } from '@ember/helper'
import { on } from '@ember/modifier'
import type { ObserveConfig } from '@benchdog-ts/core'

import { ConsoleLevelsControl, TextRowsControl } from '../components/capture-controls.gts'
import { SwitchControl, SwitchLayout } from '../components/flag-controls.gts'
import KeyHints, { LIST_KEYS } from '../components/key-hints.gts'
import ListInspector from '../components/list-inspector.gts'
import PageToolbar from '../components/page-toolbar.gts'
import RedactRuleFields from '../components/redact-rule-fields.gts'
import RedactRulesControl from '../components/redact-rules-control.gts'
import type PrivacyController from '../controllers/privacy.ts'
import { PrivacySettings, validatePrivacy } from '../observe.ts'
import type { RuleRow } from '../observe.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

const positions = (rows: RuleRow[]) => rows.map((_, i) => String(i + 1))
const at = (rows: RuleRow[], sel: string) => rows[Number(sel) - 1]
const toNumber = (sel: string) => Number(sel)
const join = (items: string[]) => items.join(', ')
const orNone = (text: string) => text || 'none'
const selectors = (text: string) =>
  text
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean)
    .join(', ')

/**
 * The privacy settings. The redaction rules are a list, and the inspector shows the fields of
 * the selected rule (the console workspace PRD, WI-6). The other settings stay on the page.
 */
export default class PrivacyPage extends Component<{
  Args: { model: { config: ObserveConfig | null }; controller: PrivacyController }
}> {
  @service declare api: ApiService
  @service declare session: SessionService
  @tracked error = ''
  @tracked saved = false
  @tracked editUnmask = false
  @tracked editCapture = false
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

  toggleUnmask = () => (this.editUnmask = !this.editUnmask)
  toggleCapture = () => (this.editCapture = !this.editCapture)

  removeRule = (row: RuleRow) => {
    this.model.rules = this.model.rules.filter(r => r !== row)
    this.args.controller.close()
  }

  <template>
    <ListInspector
      @label="Redaction rule"
      @selected={{@controller.sel}}
      @ids={{positions this.model.rules}}
      @onSelect={{@controller.select}}
      @onClose={{@controller.close}}
      data-test-privacy
    >
    <:list>
    <PageToolbar @title="Privacy" @sub="the SDKs and the Collector apply these rules" />
    {{#if this.error}}
      <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
    {{/if}}
    {{#if this.saved}}
      <Alert data-test-saved as |a|><a.Description>The rules are saved. Write the Collector config again: benchdog collector-config.</a.Description></Alert>
    {{/if}}
    {{#if @model.config}}
      <Form @model={{this.model}} @name="privacy" @validator={{validatePrivacy}} @onSubmit={{this.save}} class="bd-privacy-form" as |f|>
        <f.Field @for="rules" @control={{component RedactRulesControl route="privacy" selected=@controller.sel onSelect=@controller.select}} @label={{concat "Redaction rules · " this.model.rules.length}} @hint="They apply in this order. A key rule matches a key, or a key that ends with . and the key." />
        <section class="bd-trust-box" aria-label="Replay unmask list">
          <div class="bd-trust-box-head">
            <h2>Replay unmask list</h2>
            <button type="button" class="bd-link-button" aria-expanded={{if this.editUnmask "true" "false"}} {{on "click" this.toggleUnmask}}>{{if this.editUnmask "Done" "Edit"}}<span class="bd-sr-only"> the replay unmask list</span></button>
          </div>
          {{#if this.editUnmask}}
            <f.Field @for="unmask" @control="textarea" @label="Replay unmask list" @hint="One selector on each line, for example [data-test-price]. Replay shows the text of these elements." />
          {{else}}
            <p class="bd-muted bd-trust-small" data-test-unmask-summary>All text and inputs are masked{{#if (selectors this.model.unmask)}}, except: <span class="bd-mono">{{selectors this.model.unmask}}</span>{{/if}}.</p>
          {{/if}}
        </section>
        <section class="bd-trust-box" aria-label="Capture rules">
          <div class="bd-trust-box-head">
            <h2>Capture rules</h2>
            <button type="button" class="bd-link-button" aria-expanded={{if this.editCapture "true" "false"}} {{on "click" this.toggleCapture}}>{{if this.editCapture "Done" "Edit"}}<span class="bd-sr-only"> the capture rules</span></button>
          </div>
          {{#if this.editCapture}}
            <fieldset class="bd-fieldset" role="group" aria-label="Capture rules" data-test-capture>
              <legend class="bd-sr-only">Capture rules of the replay</legend>
              <p class="bd-muted">The replay records these only with replay consent and a sample hit. The redaction rules apply to each console message, URL, header and body before it leaves the page.</p>
              <f.Field @for="consoleLevels" @control={{ConsoleLevelsControl}} @label="Console levels" @hint="The console calls that the replay records. Clear all of them to record no console." />
              <f.Field @for="networkAllow" @control={{component TextRowsControl noun="URL" placeholder="https://shop.example/orders"}} @label="Network allow list" @hint="Headers and bodies are recorded only for these URLs. Use a URL prefix, and * for one whole path segment." />
              <f.Field @for="headers" @control={{component TextRowsControl noun="header" placeholder="content-type"}} @label="Headers to record" @hint="Only for the URLs on the allow list. Authorization, cookies and other credentials are never recorded." />
              <f.Field @for="bodies" @control={{SwitchControl}} @layout={{SwitchLayout}} @label="Record bodies" @hint="The request and response bodies of the URLs on the allow list, at most 150,000 characters each." />
              <f.Field @for="salt" @label="Salt" @hint="For hash rules. Use 32 characters or more, or leave it empty and the server makes one. The browser gets it, so it is not a secret." />
            </fieldset>
          {{else}}
            <dl class="bd-kv" data-test-capture-summary>
              <dt>Console levels</dt><dd>{{orNone (join this.model.consoleLevels)}}</dd>
              <dt>Network allow list</dt><dd class="bd-mono bd-trust-small">{{orNone (join this.model.networkAllow)}}</dd>
              <dt>Headers to record</dt><dd class="bd-mono bd-trust-small">{{orNone (join this.model.headers)}}</dd>
              <dt>Record bodies</dt><dd>{{if this.model.bodies "On" "Off"}}</dd>
              <dt>Salt</dt><dd class="bd-mono bd-trust-small">{{if this.model.salt "••••••" "the server makes one"}}</dd>
            </dl>
          {{/if}}
        </section>
        <f.Field @for="reason" @control="textarea" @label="Reason" />
        <f.Submit>Save the rules</f.Submit>
      </Form>
      <KeyHints @keys={{LIST_KEYS}} />
    {{else}}
      <Alert data-test-no-config as |a|>
        <a.Title>This backend does not keep the Observe config</a.Title>
        <a.Description>Give createAdminApi an observeConfig store (see the guide, Observe).</a.Description>
      </Alert>
    {{/if}}
    </:list>
    <:pane as |pane|>
      {{#let (at this.model.rules @controller.sel) as |row|}}
        {{#if row}}
          <pane.Header><pane.Title>Rule {{@controller.sel}}: <span class="bd-mono">{{row.id}}</span></pane.Title></pane.Header>
          <pane.Body class="bd-inspector-body">
            <div class="bd-redact-fields" role="group" aria-label="Rule {{@controller.sel}}">
              <RedactRuleFields @row={{row}} @n={{toNumber @controller.sel}} @onRemove={{this.removeRule}} />
            </div>
            <p class="bd-muted">Save the rules with a reason on the page.</p>
          </pane.Body>
        {{else}}
          <pane.Header><pane.Title>Redaction rule</pane.Title></pane.Header>
          <pane.Body><p class="bd-muted" data-test-no-selection>This rule is not in the list.</p></pane.Body>
        {{/if}}
      {{/let}}
    </:pane>
    </ListInspector>
  </template>
}
