import type { TOC } from '@ember/component/template-only'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'

import IssueList from '../components/issue-list.gts'
import ListInspector from '../components/list-inspector.gts'
import type IssuesController from '../controllers/issues.ts'
import type { Issue } from '../services/api.ts'

const STATES = [
  { state: '', label: 'All' },
  { state: 'open', label: 'Open' },
  { state: 'regressed', label: 'Regressed' },
  { state: 'resolved', label: 'Resolved' },
  { state: 'ignored', label: 'Ignored' },
]

const ids = (issues: Issue[]) => issues.map(i => i.fingerprint)
const find = (issues: Issue[], fingerprint: string) => issues.find(i => i.fingerprint === fingerprint)
const time = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)}`
const releases = (i: Issue) => i.releases.map(r => r.release).join(', ')

/**
 * The issues, with the selected issue in the inspector (the console workspace PRD, FR-1 to FR-3).
 * The issue page shows its events, its stack and its state.
 */
const IssuesPage: TOC<{
  Args: { model: { issues: Issue[]; state: string }; controller: IssuesController }
}> = <template>
  <ListInspector
    @label="Issue"
    @selected={{@controller.sel}}
    @ids={{ids @model.issues}}
    @onSelect={{@controller.select}}
    @onClose={{@controller.close}}
    @onOpen={{@controller.open}}
  >
    <:list>
      <div class="bd-page-header">
        <div>
          <h1>Issues</h1>
          <p class="bd-subtitle">The errors of the last 14 days, in groups with the same fingerprint. A resolved issue regresses when its error comes back.</p>
        </div>
        <LinkTo @route="releases" class="bd-button-link">Releases and source maps</LinkTo>
      </div>
      <nav class="bd-segmented" aria-label="Issue state">
        {{#each STATES as |s|}}
          <LinkTo @route="issues" @query={{hash state=s.state}}>{{s.label}}</LinkTo>
        {{/each}}
      </nav>
      {{#if @model.issues.length}}
        <IssueList @issues={{@model.issues}} @selected={{@controller.sel}} @onSelect={{@controller.select}} />
      {{else}}
        <p class="bd-muted" data-test-no-issues>No issues.</p>
      {{/if}}
    </:list>
    <:pane as |pane|>
      {{#let (find @model.issues @controller.sel) as |issue|}}
        {{#if issue}}
          <pane.Header>
            <pane.Title><span class="bd-mono">{{issue.type}}</span> {{issue.message}}</pane.Title>
          </pane.Header>
          <pane.Body class="bd-inspector-body">
            <dl class="bd-kv" data-test-issue-summary>
              <dt>State</dt><dd><span class="bd-pill" data-tone={{if (isOpen issue) "on" "off"}}>{{issue.state}}</span></dd>
              <dt>Events</dt><dd>{{issue.count}}</dd>
              <dt>First seen</dt><dd>{{time issue.firstSeen}}</dd>
              <dt>Last seen</dt><dd>{{time issue.lastSeen}}</dd>
              <dt>Releases</dt><dd class="bd-mono">{{releases issue}}</dd>
            </dl>
            <LinkTo @route="issue" @model={{issue.fingerprint}} class="bd-button-link">Open the issue page</LinkTo>
          </pane.Body>
        {{else}}
          <pane.Header><pane.Title>Issue</pane.Title></pane.Header>
          <pane.Body><p class="bd-muted" data-test-no-selection>This issue is not in the list.</p></pane.Body>
        {{/if}}
      {{/let}}
    </:pane>
  </ListInspector>
</template>

const isOpen = (i: Issue) => i.state === 'open'

export default IssuesPage
