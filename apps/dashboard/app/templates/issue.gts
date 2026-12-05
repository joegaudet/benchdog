import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import { Alert } from '@ember-joinery/ember'
import type { CodeHostKind, IssueState } from '@benchdog-ts/core'

import IssueEventView from '../components/issue-event.gts'
import { IssueStatusDraft, validateIssueStatus } from '../observe.ts'
import type ApiService from '../services/api.ts'
import type { Issue, IssueEventDetail } from '../services/api.ts'
import type SessionService from '../services/session.ts'

const STATES: IssueState[] = ['open', 'resolved', 'ignored']

export default class IssuePage extends Component<{ Args: { model: { issue: Issue; events: IssueEventDetail[]; codeHosts?: Record<string, CodeHostKind> } } }> {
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
    {{#each @model.events as |event|}}
      <IssueEventView @event={{event}} @codeHosts={{@model.codeHosts}} />
    {{/each}}
  </template>
}
