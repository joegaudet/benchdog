import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { guidFor } from '@ember/object/internals'
import { LinkTo } from '@ember/routing'
import { Form } from '@ember-formwright/ember'
import { Alert, Button, Input } from '@ember-joinery/ember'
import type { Flag, Gates } from '@benchdog-ts/core'

import ActorField from './actor-field.gts'
import { GroupsControl, PercentControl, SwitchControl, SwitchLayout } from './flag-controls.gts'
import TargetingEditor from './targeting-editor.gts'
import { ApiError } from '../services/api.ts'
import { whoGetsIt } from '../summary.ts'
import type ApiService from '../services/api.ts'
import type { Audience, AudienceGroup } from '../services/api.ts'
import type SessionService from '../services/session.ts'

/** The editable gates of a flag, as form values. */
class GateModel {
  @tracked owner: string
  @tracked enabled: boolean
  @tracked everyone: boolean
  @tracked actors: string[]
  @tracked groups: string[]
  @tracked percentageOfActors: number | null
  @tracked percentageOfTime: number | null
  @tracked reason = ''

  constructor(flag: Flag) {
    const g = flag.gates ?? {}
    this.owner = flag.owner ?? ''
    this.enabled = flag.enabled !== false
    this.everyone = g.boolean === true
    this.actors = g.actors ?? []
    this.groups = g.groups ?? []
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
    set('boolean', true, !this.everyone)
    set('actors', this.actors, this.actors.length === 0)
    set('groups', this.groups, this.groups.length === 0)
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

/** The fields that the save writes. The reason is not one of them. */
const FIELDS = [
  'owner',
  'enabled',
  'everyone',
  'actors',
  'groups',
  'percentageOfActors',
  'percentageOfTime',
] as const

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
  Args: {
    flag: Flag
    etag: string | null
    segments: string[]
    /** The groups and the actor types. `null` when the backend does not have the audience API. */
    audience: Audience | null
    onSaved: () => void
  }
}

/** The gate form, the targeting editor, and the kill and promote actions, for one flag. */
export default class FlagEditor extends Component<Signature> {
  @service declare api: ApiService
  @service declare session: SessionService

  @tracked error = ''
  @tracked notice = ''
  @tracked actionReason = ''
  @tracked checkActor = ''
  @tracked checked: { enabled: boolean; text: string } | null = null
  checkId = `${guidFor(this)}-check`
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

  get lookup() {
    return this.args.audience?.actorLookup === true
  }

  get actorsHint() {
    const id = 'An actor id is a type and an id, for example user:42.'
    return this.lookup
      ? `${id} Type a name to find an actor, or paste a list of ids.`
      : `${id} Press Enter to add an id, or paste a list.`
  }

  get actorCount() {
    const n = this.model.actors.length
    return `${n} actor${n === 1 ? '' : 's'}`
  }

  /**
   * The groups that the form offers: each group that the app knows, and each group of this flag.
   * A group that only another flag names is not in code, so the form does not offer it.
   */
  get groupRows(): AudienceGroup[] {
    const own = this.args.flag.gates?.groups ?? []
    return (this.args.audience?.groups ?? []).filter(
      g => g.registered || g.description !== undefined || own.includes(g.key),
    )
  }

  get who() {
    return whoGetsIt(this.args.flag)
  }

  get changes() {
    const saved = new GateModel(this.args.flag)
    const n = FIELDS.filter(
      key => JSON.stringify(this.model[key]) !== JSON.stringify(saved[key]),
    ).length
    return n === 0 ? 'No changes' : `${n} change${n === 1 ? '' : 's'} not saved`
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

  setCheckActor = (value: string) => (this.checkActor = value)

  check = async () => {
    const actor = this.checkActor.trim()
    if (!actor) return
    try {
      const { enabled, reason } = await this.api.check(this.session.environment, this.args.flag.key, actor)
      this.checked = { enabled, text: `${enabled ? 'On' : 'Off'}. ${reason}.` }
    } catch (e) {
      this.checked = { enabled: false, text: e instanceof Error ? e.message : String(e) }
    }
  }

  /** The field is in the gate form. Enter must check the actor, and must not send the form. */
  checkOnEnter = (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    void this.check()
  }

  <template>
    {{#if this.error}}
      <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
    {{/if}}
    {{#if this.notice}}
      <Alert data-test-notice as |a|><a.Description>{{this.notice}}</a.Description></Alert>
    {{/if}}

    {{#unless this.readonly}}
      <section class="bd-flag-actions" aria-label="Actions">
        <Input
          aria-label="Reason for the action"
          placeholder="Reason for a kill or a promotion"
          data-test-action-reason
          @value={{this.actionReason}}
          @onValueChange={{this.setActionReason}}
        />
        {{#if this.promotesTo}}
          <Button @variant="outline" data-test-promote {{on "click" this.promote}}>Promote to {{this.promotesTo}}</Button>
        {{/if}}
        <Button @variant="destructive" data-test-kill {{on "click" this.kill}}>Kill switch</Button>
      </section>
    {{/unless}}

    <Form
      @model={{this.model}}
      @name="gates"
      @validator={{validate}}
      @onSubmit={{this.save}}
      @disabled={{this.readonly}}
      as |f|
    >
      <div class="bd-flag-grid">
        <div class="bd-flag-main">
          <section class="bd-card" aria-labelledby="bd-status-title">
            <div class="bd-card-head"><h2 id="bd-status-title">Status</h2></div>
            <f.Field
              class="bd-card-part bd-switch-field"
              @for="enabled"
              @control={{SwitchControl}}
              @layout={{SwitchLayout}}
              @label="Enabled"
              @hint="Off is the kill switch: no one gets the flag."
            />
            <f.Field
              class="bd-card-part bd-switch-field"
              @for="everyone"
              @control={{SwitchControl}}
              @layout={{SwitchLayout}}
              @label="On for everyone"
              @hint="When this is on, the audience and the rollout below do not apply."
            />
          </section>

          <section class="bd-card" aria-labelledby="bd-audience-title">
            <div class="bd-card-head">
              <h2 id="bd-audience-title">Audience</h2>
              <p class="bd-subtitle">The flag is on for each actor and each group in this list.</p>
            </div>
            <div class="bd-card-part">
              <p class="bd-part-aside">
                <span data-test-actor-count>{{this.actorCount}}</span>
                {{#if @audience}}<LinkTo @route="audience">Actor types</LinkTo>{{/if}}
              </p>
              <f.Field @for="actors" @control={{ActorField}} @label="Actors" @hint={{this.actorsHint}} as |field|>
                <field.Control @lookup={{this.lookup}} />
              </f.Field>
            </div>
            <div class="bd-card-part">
              {{#if @audience}}
                <p class="bd-part-aside"><LinkTo @route="audience" data-test-manage-groups>Manage groups</LinkTo></p>
                <f.Field @for="groups" @control={{GroupsControl}} @label="Groups" @options={{this.groupRows}} />
              {{else}}
                <f.Field
                  @for="groups"
                  @control={{ActorField}}
                  @label="Groups"
                  @hint="The names of groups that your app registers in code. Press Enter to add a name."
                />
              {{/if}}
            </div>
          </section>

          <section class="bd-card" aria-labelledby="bd-rollout-title">
            <div class="bd-card-head">
              <h2 id="bd-rollout-title">Rollout</h2>
              <p class="bd-subtitle">A share of all the other actors, or a share of all checks.</p>
            </div>
            <div class="bd-card-part bd-rollout-fields">
              <f.Field
                @for="percentageOfActors"
                @control={{PercentControl}}
                @label="Percentage of actors"
                @hint="The same actor always gets the same answer. An actor that is in at 25% stays in at 50%."
                @min={{0}}
                @max={{100}}
                @step={{0.001}}
              />
              <f.Field
                @for="percentageOfTime"
                @control={{PercentControl}}
                @label="Percentage of time"
                @hint="A random share of checks. Use it for load tests, not for a release to users."
                @min={{0}}
                @max={{100}}
                @step={{0.001}}
              />
            </div>
          </section>

          {{#unless this.readonly}}
            <section class="bd-card bd-savebar" aria-label="Save the changes">
              <div class="bd-savebar-reason">
                <f.Field @for="reason" @label="Reason" @placeholder="Why do you make this change?" />
                <p class="bd-savebar-count" role="status" data-test-changes>{{this.changes}}</p>
              </div>
              <f.Reset data-test-discard>Discard</f.Reset>
              <f.Submit>Save changes</f.Submit>
            </section>
          {{/unless}}
        </div>

        <aside class="bd-flag-side" aria-label="Summary">
          <section class="bd-card bd-card-part" aria-labelledby="bd-who-title">
            <h2 class="bd-eyebrow" id="bd-who-title">Who gets it now</h2>
            <ul class="bd-who" data-test-who>
              {{#each this.who as |line|}}
                <li class={{if line.muted "bd-muted"}}><strong>{{line.lead}}</strong> <span>{{line.text}}</span></li>
              {{/each}}
            </ul>
            {{#if this.session.audience}}
              <div class="bd-check">
                <label class="fw-label" for={{this.checkId}}>Check an actor</label>
                <div class="bd-check-row">
                  <Input
                    id={{this.checkId}}
                    class="bd-mono"
                    placeholder="user:42"
                    spellcheck="false"
                    aria-describedby="{{this.checkId}}-hint"
                    data-test-check-actor
                    @value={{this.checkActor}}
                    @onValueChange={{this.setCheckActor}}
                    {{on "keydown" this.checkOnEnter}}
                  />
                  <Button type="button" @variant="outline" data-test-check {{on "click" this.check}}>Check</Button>
                </div>
                <p class="bd-check-result" role="status" data-on={{if this.checked.enabled "true"}} data-test-check-result>{{this.checked.text}}</p>
                <p class="fw-hint" id="{{this.checkId}}-hint" data-test-check-hint>
                  The check uses the saved flag and the actor id only. A gate that reads other properties can give a different answer in your app.
                </p>
              </div>
            {{/if}}
          </section>
          <section class="bd-card bd-card-part">
            <f.Field @for="owner" @label="Owner" @hint="A team, a person or an email. It does not change who gets the flag." />
          </section>
        </aside>
      </div>
    </Form>

    <TargetingEditor @flag={{@flag}} @segments={{@segments}} @readonly={{this.readonly}} @onSave={{this.saveTargeting}} />
  </template>
}
