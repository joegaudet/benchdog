import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import type RouterService from '@ember/routing/router-service'
import { Alert, Button, Input, Table } from '@ember-joinery/ember'
import type { FlagSet } from '@benchdog-ts/core'

import ExpressionEditor from '../components/expression-editor.gts'
import { Condition, Group, describe, fromExpression, problems, segmentUsers, toExpression } from '../expression-model.ts'
import type { Node } from '../expression-model.ts'
import { ApiError } from '../services/api.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

const NAME = /^[a-z0-9][a-z0-9_.:-]*$/

/** A segment in the editor. A new segment has no name yet. */
class SegmentDraft {
  @tracked name: string
  @tracked root: Node | null
  @tracked reason = ''
  constructor(
    readonly isNew: boolean,
    name: string,
    root: Node | null,
  ) {
    this.name = name
    this.root = root
  }
}

export default class SegmentsPage extends Component<{ Args: { model: FlagSet } }> {
  @service declare api: ApiService
  @service declare session: SessionService
  @service declare router: RouterService

  @tracked draft: SegmentDraft | null = null
  @tracked shown: string[] = []
  @tracked error = ''
  /** The flags that use the segment, when the API refuses to delete it. */
  @tracked blockers: string[] = []
  @tracked notice = ''

  get readonly() {
    return !this.session.canWrite
  }

  get names(): string[] {
    return Object.keys(this.args.model.segments ?? {}).sort()
  }

  get rows() {
    const segments = this.args.model.segments ?? {}
    return this.names.map(name => ({
      name,
      summary: describe(fromExpression(segments[name]!)),
      users: segmentUsers(this.args.model, name),
    }))
  }

  #reset() {
    this.shown = []
    this.error = ''
    this.blockers = []
    this.notice = ''
  }

  create = () => {
    this.#reset()
    this.draft = new SegmentDraft(true, '', new Group('All', [new Condition('', 'Equal', 'string', '')]))
  }

  edit = (name: string) => {
    this.#reset()
    this.draft = new SegmentDraft(false, name, fromExpression(this.args.model.segments![name]!))
  }

  close = () => {
    this.draft = null
    this.shown = []
  }

  setName = (name: string) => (this.draft!.name = name)
  setRoot = (root: Node | null) => (this.draft!.root = root)
  setReason = (reason: string) => (this.draft!.reason = reason)

  #problems(d: SegmentDraft): string[] {
    const found = new Set<string>()
    if (d.isNew && !NAME.test(d.name))
      found.add('Use lowercase letters, digits and . _ : - for the name (for example beta-testers).')
    if (d.isNew && this.names.includes(d.name)) found.add(`A segment named ${d.name} exists.`)
    if (!d.root) found.add('A segment needs a condition.')
    for (const p of problems(d.root)) found.add(p)
    if (!d.reason.trim()) found.add('Say why you make this change. It goes in the audit log.')
    return [...found]
  }

  #run = async (work: () => Promise<string>) => {
    this.error = ''
    this.blockers = []
    this.notice = ''
    try {
      this.notice = await work()
      this.draft = null
      await this.router.refresh()
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
      if (e instanceof ApiError && e.status === 409 && this.draft)
        this.blockers = segmentUsers(this.args.model, this.draft.name).flags
    }
  }

  #approvalOr = (approval: unknown, done: string) =>
    approval ? 'Sent for approval. A second person with the approver role must approve it.' : done

  save = () => {
    const d = this.draft!
    this.shown = this.#problems(d)
    if (this.shown.length) return
    void this.#run(async () => {
      const { approval } = await this.api.putSegment(this.session.environment, d.name, toExpression(d.root!), d.reason)
      return this.#approvalOr(approval, `Saved the segment ${d.name}.`)
    })
  }

  delete = () => {
    const d = this.draft!
    this.shown = d.reason.trim() ? [] : ['Say why you delete this segment. It goes in the audit log.']
    if (this.shown.length) return
    void this.#run(async () => {
      const { approval } = await this.api.deleteSegment(this.session.environment, d.name, d.reason)
      return this.#approvalOr(approval, `Deleted the segment ${d.name}.`)
    })
  }

  <template>
    <div class="bd-page-header">
      <div>
        <h1>Segments</h1>
        <p class="bd-subtitle">Named groups of actors in {{this.session.environment}}. Rules and expression gates use them.</p>
      </div>
      {{#unless this.readonly}}
        <Button data-test-new-segment {{on "click" this.create}}>
          <svg class="bd-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
          New segment
        </Button>
      {{/unless}}
    </div>

    {{#if this.error}}
      <Alert @variant="destructive" data-test-error as |a|>
        <a.Description>
          {{this.error}}
          {{#if this.blockers.length}}
            <span class="bd-blockers">Remove the segment from these flags first:
              {{#each this.blockers as |key|}}
                <LinkTo class="bd-flag-key" @route="flag" @model={{key}}>{{key}}</LinkTo>
              {{/each}}
            </span>
          {{/if}}
        </a.Description>
      </Alert>
    {{/if}}
    {{#if this.notice}}
      <Alert data-test-notice as |a|><a.Description>{{this.notice}}</a.Description></Alert>
    {{/if}}

    {{#if this.draft}}
      <section class="bd-card bd-segment-editor" data-test-segment-editor aria-labelledby="bd-segment-title">
        <fieldset class="bd-fieldset" disabled={{this.readonly}}>
          <ExpressionEditor
            @root={{this.draft.root}}
            @onChange={{this.setRoot}}
            @segments={{this.names}}
            @readonly={{this.readonly}}
            @empty="This segment has no conditions."
          >
            <:title>
              <h2 id="bd-segment-title">
                {{#if this.draft.isNew}}New segment{{else}}Segment <span class="bd-mono">{{this.draft.name}}</span>{{/if}}
              </h2>
              <p class="bd-subtitle">An actor is in the segment when it matches these conditions.</p>
              {{#if this.draft.isNew}}
                <label class="bd-ref-setting bd-segment-name">
                  <span>Name</span>
                  <Input
                    class="bd-mono"
                    placeholder="beta-testers"
                    spellcheck="false"
                    data-test-segment-name-input
                    @value={{this.draft.name}}
                    @onValueChange={{this.setName}}
                  />
                </label>
              {{/if}}
            </:title>
          </ExpressionEditor>
        </fieldset>
        {{#if this.shown.length}}
          <ul class="bd-problems" role="alert" data-test-problems>
            {{#each this.shown as |p|}}<li>{{p}}</li>{{/each}}
          </ul>
        {{/if}}
        <div class="bd-actions bd-card-foot">
          {{#unless this.readonly}}
            <Input
              aria-label="Reason for the segment change"
              placeholder="Why do you make this change?"
              data-test-segment-reason
              @value={{this.draft.reason}}
              @onValueChange={{this.setReason}}
            />
            <Button data-test-save-segment {{on "click" this.save}}>Save segment</Button>
            {{#unless this.draft.isNew}}
              <Button @variant="destructive" data-test-delete-segment {{on "click" this.delete}}>Delete</Button>
            {{/unless}}
          {{/unless}}
          <Button @variant="outline" data-test-close-segment {{on "click" this.close}}>Close</Button>
        </div>
      </section>
    {{/if}}

    {{#if this.rows.length}}
      <div class="bd-card bd-section-tight">
        <Table as |t|>
          <t.Header>
            <t.Row>
              <t.Head>Segment</t.Head>
              <t.Head>Matches</t.Head>
              <t.Head>Used by</t.Head>
              <t.Head><span class="bd-visually-hidden">Actions</span></t.Head>
            </t.Row>
          </t.Header>
          <t.Body>
            {{#each this.rows as |row|}}
              <t.Row data-test-segment-row={{row.name}}>
                <t.Cell class="bd-mono bd-segment-cell">{{row.name}}</t.Cell>
                <t.Cell class="bd-wrap" data-test-segment-summary>{{row.summary}}</t.Cell>
                <t.Cell class="bd-wrap bd-used-by" data-test-used-by>
                  {{#each row.users.flags as |key|}}
                    <LinkTo class="bd-flag-key" @route="flag" @model={{key}}>{{key}}</LinkTo>
                  {{/each}}
                  {{#each row.users.segments as |name|}}
                    <span class="bd-muted">segment {{name}}</span>
                  {{/each}}
                  {{#unless row.users.flags.length}}{{#unless row.users.segments.length}}<span class="bd-muted">Not used</span>{{/unless}}{{/unless}}
                </t.Cell>
                <t.Cell class="bd-align-end">
                  <Button
                    @variant="outline"
                    @size="sm"
                    aria-label="{{if this.readonly 'View' 'Edit'}} segment {{row.name}}"
                    data-test-edit-segment={{row.name}}
                    {{on "click" (fn this.edit row.name)}}
                  >{{if this.readonly "View" "Edit"}}</Button>
                </t.Cell>
              </t.Row>
            {{/each}}
          </t.Body>
        </Table>
      </div>
    {{else}}
      <div class="bd-card bd-empty-state">
        <svg class="bd-empty-icon" viewBox="0 0 20 20" aria-hidden="true"><circle cx="7.5" cy="8" r="2.5" /><circle cx="13" cy="8" r="2.5" /><path d="M3 16c.6-2.3 2.4-3.5 4.5-3.5s3.9 1.2 4.5 3.5M11 12.6c.6-.1 1.3-.1 2 0 2.1.3 3.5 1.5 4 3.4" /></svg>
        <p class="bd-empty" data-test-empty>No segments in {{this.session.environment}} yet.</p>
        <p class="bd-empty-hint">A segment names a group of actors, for example everyone on the pro plan.</p>
      </div>
    {{/if}}
  </template>
}
