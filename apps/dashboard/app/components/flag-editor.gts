import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { Form } from '@ember-formwright/ember'
import { Alert, Button, Input } from '@ember-joinery/ember'
import type { Flag, Gates } from '@benchdog-ts/core'

import TargetingEditor from './targeting-editor.gts'
import { ApiError } from '../services/api.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

const lines = (text: string): string[] =>
  text
    .split(/[\n,]/)
    .map(s => s.trim())
    .filter(Boolean)

/** The editable gates of a flag, as form values. */
class GateModel {
  @tracked owner: string
  @tracked enabled: boolean
  @tracked everyone: boolean
  @tracked actors: string
  @tracked groups: string
  @tracked percentageOfActors: number | null
  @tracked percentageOfTime: number | null
  @tracked reason = ''

  constructor(flag: Flag) {
    const g = flag.gates ?? {}
    this.owner = flag.owner ?? ''
    this.enabled = flag.enabled !== false
    this.everyone = g.boolean === true
    this.actors = (g.actors ?? []).join('\n')
    this.groups = (g.groups ?? []).join('\n')
    this.percentageOfActors = g.percentageOfActors ?? 0
    this.percentageOfTime = g.percentageOfTime ?? 0
  }

  /** The flag with this owner and these gates. Empty values are left out, and other fields stay. */
  apply(flag: Flag): Flag {
    const gates: Gates = { ...flag.gates }
    const set = <K extends keyof Gates>(key: K, value: Gates[K], empty: boolean) => {
      if (empty) delete gates[key]
      else gates[key] = value
    }
    const actors = lines(this.actors)
    const groups = lines(this.groups)
    set('boolean', true, !this.everyone)
    set('actors', actors, actors.length === 0)
    set('groups', groups, groups.length === 0)
    set('percentageOfActors', this.percentageOfActors ?? 0, !this.percentageOfActors)
    set('percentageOfTime', this.percentageOfTime ?? 0, !this.percentageOfTime)
    const { enabled: _enabled, gates: _gates, owner: _owner, ...rest } = flag
    const owner = this.owner.trim()
    return {
      ...rest,
      ...(owner ? { owner } : {}),
      ...(this.enabled ? {} : { enabled: false }),
      ...(Object.keys(gates).length ? { gates } : {}),
    }
  }
}

const validate = (m: GateModel) => {
  const errors: Record<string, string[]> = {}
  for (const key of ['percentageOfActors', 'percentageOfTime'] as const) {
    const n = m[key] ?? 0
    if (Number.isNaN(n) || n < 0 || n > 100) errors[key] = ['Use a number from 0 to 100']
  }
  if (m.owner.trim().length > 200) errors.owner = ['Use 200 characters or fewer.']
  if (!m.reason.trim()) errors.reason = ['Say why you make this change. It goes in the audit log.']
  return errors
}

interface Signature {
  Args: { flag: Flag; etag: string | null; segments: string[]; onSaved: () => void }
}

/** The gate form, the targeting editor, and the kill and promote actions, for one flag. */
export default class FlagEditor extends Component<Signature> {
  @service declare api: ApiService
  @service declare session: SessionService

  @tracked error = ''
  @tracked notice = ''
  @tracked actionReason = ''
  #model: GateModel | undefined
  #modelFor: Flag | undefined

  /** The form model. It is made again when the route loads a new version of the flag. */
  get model(): GateModel {
    if (this.#modelFor !== this.args.flag) {
      this.#model = new GateModel(this.args.flag)
      this.#modelFor = this.args.flag
    }
    return this.#model!
  }

  get readonly() {
    return !this.session.canWrite
  }

  get promotesTo() {
    const to = this.session.current?.promotesTo
    return to && this.session.can('editor', to) ? to : null
  }

  #run = async (work: () => Promise<string>) => {
    this.error = ''
    this.notice = ''
    try {
      this.notice = await work()
      this.args.onSaved()
    } catch (e) {
      this.error =
        e instanceof ApiError && e.status === 412
          ? 'Someone changed this flag after you opened it. Load the page again to see the change.'
          : e instanceof Error
            ? e.message
            : String(e)
    }
  }

  #put = async (flag: Flag, reason: string) => {
    const { approval } = await this.api.putFlag(this.session.environment, flag, reason, this.args.etag)
    return approval
      ? 'Sent for approval. A second person with the approver role must approve it.'
      : 'Saved.'
  }

  save = (m: GateModel) => this.#run(() => this.#put(m.apply(this.args.flag), m.reason))

  saveTargeting = (flag: Flag, reason: string) => this.#run(() => this.#put(flag, reason))

  setActionReason = (value: string) => (this.actionReason = value)

  needReason = () => {
    if (this.actionReason.trim()) return true
    this.error = 'Say why, in the reason field next to the buttons.'
    return false
  }

  kill = () =>
    this.needReason() &&
    this.#run(async () => {
      await this.api.kill(this.session.environment, this.args.flag.key, this.actionReason)
      return 'The flag is off for everyone in this environment.'
    })

  promote = () =>
    this.needReason() &&
    this.#run(async () => {
      await this.api.promote(this.session.environment, this.args.flag.key, this.promotesTo!, this.actionReason)
      return `Copied to ${this.promotesTo}.`
    })

  <template>
    {{#if this.error}}
      <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
    {{/if}}
    {{#if this.notice}}
      <Alert data-test-notice as |a|><a.Description>{{this.notice}}</a.Description></Alert>
    {{/if}}

    <section class="bd-card bd-card-padded">
      <div class="bd-card-header">
        <h2>Who gets it</h2>
        <p class="bd-subtitle">Each change goes in the audit log with your reason.</p>
      </div>
      <Form
        @model={{this.model}}
        @name="gates"
        @validator={{validate}}
        @onSubmit={{this.save}}
        @disabled={{this.readonly}}
        as |f|
      >
        <f.Field @for="owner" @label="Owner" @hint="A team, a person or an email. It does not change who gets the flag." />
        <f.Field @for="enabled" @control="checkbox" @label="Enabled" @hint="Off is the kill switch: no one gets the flag." />
        <f.Field @for="everyone" @control="checkbox" @label="On for everyone" />
        <f.Field @for="actors" @control="textarea" @label="Actors" @hint="Actor ids, one on each line, for example user:42." />
        <f.Field @for="groups" @control="textarea" @label="Groups" @hint="Groups that your app registers in code." />
        <f.Field @for="percentageOfActors" @control="number" @label="Percentage of actors" @min={{0}} @max={{100}} @step={{0.001}} />
        <f.Field @for="percentageOfTime" @control="number" @label="Percentage of time" @min={{0}} @max={{100}} @step={{0.001}} />
        <f.Field @for="reason" @label="Reason" @placeholder="Why do you make this change?" />
        {{#unless this.readonly}}
          <f.Submit>Save</f.Submit>
        {{/unless}}
      </Form>
    </section>

    <TargetingEditor @flag={{@flag}} @segments={{@segments}} @readonly={{this.readonly}} @onSave={{this.saveTargeting}} />

    {{#unless this.readonly}}
      <section class="bd-card bd-card-padded bd-actions-card" aria-label="Actions">
        <div class="bd-card-header">
          <h2>Actions</h2>
          <p class="bd-subtitle">The kill switch turns the flag off at once. A promotion copies it to the next environment.</p>
        </div>
        <div class="bd-actions">
          <Input
            aria-label="Reason for the action"
            placeholder="Reason for a kill or a promotion"
            data-test-action-reason
            @value={{this.actionReason}}
            @onValueChange={{this.setActionReason}}
          />
          <Button @variant="destructive" data-test-kill {{on "click" this.kill}}>Kill switch</Button>
          {{#if this.promotesTo}}
            <Button @variant="outline" data-test-promote {{on "click" this.promote}}>Promote to {{this.promotesTo}}</Button>
          {{/if}}
        </div>
      </section>
    {{/unless}}
  </template>
}
