import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import { Alert } from '@ember-joinery/ember'
import type { CodeHostKind, IssueState } from '@benchdog-ts/core'

import DataGrid from '../components/data-grid.gts'
import IssueEventView from '../components/issue-event.gts'
import ListInspector from '../components/list-inspector.gts'
import { eventId } from '../controllers/issue.ts'
import type IssueController from '../controllers/issue.ts'
import { IssueStatusDraft, validateIssueStatus } from '../observe.ts'
import type ApiService from '../services/api.ts'
import type { Issue, IssueEventDetail } from '../services/api.ts'
import type SessionService from '../services/session.ts'

const STATES: IssueState[] = ['open', 'resolved', 'ignored']

const time = (e: IssueEventDetail) => e.timestamp.slice(0, 19).replace('T', ' ')
const release = (e: IssueEventDetail) => e.release
const serviceOf = (e: IssueEventDetail) => e.serviceName
const path = (e: IssueEventDetail) => e.path
const ids = (events: IssueEventDetail[]) => events.map(eventId)
const find = (events: IssueEventDetail[], id: string) => events.find(e => eventId(e) === id)
/** `selected` for the row of the event in the inspector. */
const toneOf = (selected: string) => (e: IssueEventDetail) => (eventId(e) === selected ? 'selected' : undefined)

export default class IssuePage extends Component<{
  Args: {
    model: { issue: Issue; events: IssueEventDetail[]; codeHosts?: Record<string, CodeHostKind> }
    controller: IssueController
  }
}> {
  @service declare api: ApiService
  @service declare session: SessionService
  @service declare router: RouterService
  @tracked error = ''
  @tracked model = new IssueStatusDraft(this.args.model.issue.state === 'resolved' ? 'open' : 'resolved')

  get releases() {
    return this.args.model.issue.releases.map(r => r.release).join(', ') || 'none'
  }

  save = async (m: IssueStatusDraft) => {
    this.error = ''
    try {
      const { fingerprint } = this.args.model.issue
      await this.api.putIssueState(this.session.environment, fingerprint, m.state ?? 'open', m.release.trim(), m.reason)
      this.model = new IssueStatusDraft(m.state === 'resolved' ? 'open' : 'resolved')
      await this.router.refresh()
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  <template>
    {{! The issue in the centre, with its events. The inspector shows the selected event (console WI-4). }}
    <ListInspector
      @label="Error event"
      @selected={{@controller.selected}}
      @ids={{ids @model.events}}
      @onSelect={{@controller.select}}
      @onClose={{@controller.close}}
    >
      <:list>
        <div class="bd-page-header">
          <div>
            <h1><span class="bd-mono">{{@model.issue.type}}</span> {{@model.issue.message}}</h1>
            <p class="bd-subtitle" data-test-issue-summary>{{@model.issue.state}} · {{@model.issue.count}} events · first {{@model.issue.firstSeen}} · last {{@model.issue.lastSeen}} · releases {{this.releases}}</p>
            {{#if @model.issue.status.release}}
              <p data-test-fixed-in>Fixed in release <span class="bd-mono">{{@model.issue.status.release}}</span>.</p>
            {{/if}}
          </div>
        </div>
        {{#if this.error}}
          <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
        {{/if}}
        <section class="bd-card bd-card-padded bd-narrow">
          <Form @model={{this.model}} @name="issue-state" @validator={{validateIssueStatus}} @onSubmit={{this.save}} as |f|>
            <f.Field @for="state" @control="select" @label="State" @options={{STATES}} @hint="A resolved issue regresses when its error comes back." />
            <f.Field @for="release" @label="Fixed in release" @hint="Optional, for a resolved issue. Errors from older releases do not make it regress." />
            <f.Field @for="reason" @label="Reason" />
            <f.Submit>Save the state</f.Submit>
          </Form>
        </section>
        <h2>Events</h2>
        <section class="bd-card">
          <DataGrid
            @label="Events"
            @rows={{@model.events}}
            @rowId={{eventId}}
            @onRowActivate={{@controller.select}}
            @rowTone={{toneOf @controller.selected}}
            as |g|
          >
            <g.Column @id="time" @label="Time" @value={{time}} @sortable={{true}} @minSize={{184}}>
              <:cell as |c|><LinkTo @route="issue" @model={{@model.issue.fingerprint}} @query={{hash sel=(eventId c.data)}}>{{c.text}}</LinkTo></:cell>
            </g.Column>
            <g.Column @id="release" @label="Release" @value={{release}} @sortable={{true}} @minSize={{104}} @cellKind="cheap">
              <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
            </g.Column>
            <g.Column @id="service" @label="Service" @value={{serviceOf}} @sortable={{true}} @minSize={{120}} />
            <g.Column @id="path" @label="Path" @value={{path}} @sortable={{true}} @flex={{2}} @minSize={{160}} @cellKind="cheap">
              <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
            </g.Column>
          </DataGrid>
        </section>
      </:list>
      <:pane as |pane|>
        {{#let (find @model.events @controller.selected) as |event|}}
          {{#if event}}
            <pane.Header><pane.Title>Event {{time event}}</pane.Title></pane.Header>
            <pane.Body class="bd-inspector-body">
              <IssueEventView @event={{event}} @codeHosts={{@model.codeHosts}} />
            </pane.Body>
          {{else}}
            <pane.Header><pane.Title>Error event</pane.Title></pane.Header>
            <pane.Body><p class="bd-muted" data-test-no-selection>This event is not in the last 10 events.</p></pane.Body>
          {{/if}}
        {{/let}}
      </:pane>
    </ListInspector>
  </template>
}
