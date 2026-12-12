import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'

import IssueList from '../components/issue-list.gts'
import IssueResolve from '../components/issue-resolve.gts'
import IssueTopFrame from '../components/issue-top-frame.gts'
import KeyHints, { LIST_KEYS } from '../components/key-hints.gts'
import ListInspector from '../components/list-inspector.gts'
import PageToolbar from '../components/page-toolbar.gts'
import QueryBar from '../components/query-bar.gts'
import RelativeTime from '../components/relative-time.gts'
import type IssuesController from '../controllers/issues.ts'
import type { Issue } from '../services/api.ts'

const ids = (issues: Issue[]) => issues.map(i => i.fingerprint)
const find = (issues: Issue[], fingerprint: string) => issues.find(i => i.fingerprint === fingerprint)
const releases = (i: Issue) => i.releases.map(r => r.release).join(', ')
const eq = (a: unknown, b: unknown) => a === b
const tabs = (i: Issue) => [
  { id: 'overview', label: 'Overview' },
  { id: 'releases', label: `Releases · ${i.releases.length}` },
]

/**
 * The issues, with the selected issue in the inspector (the console workspace PRD, FR-1 to FR-3,
 * FR-10 to FR-13). The chips and the query filter the issues in the browser. The issue page shows
 * its events, its stack and its state.
 */
const IssuesPage: TOC<{
  Args: { model: { issues: Issue[] }; controller: IssuesController }
}> = <template>
  <ListInspector
    @label="Issue"
    @selected={{@controller.sel}}
    @ids={{ids @controller.issues}}
    @onSelect={{@controller.select}}
    @onClose={{@controller.close}}
    @onOpen={{@controller.open}}
  >
    <:list>
      <PageToolbar @title="Issues" @sub="last 14 days">
        <LinkTo @route="releases" class="bd-button-link">Releases and source maps</LinkTo>
      </PageToolbar>
      <QueryBar
        @label="Filter issues"
        @placeholder="Type, message or release"
        @query={{@controller.q}}
        @onQuery={{@controller.setQuery}}
        @chips={{@controller.chips}}
        @active={{@controller.state}}
        @onChip={{@controller.setState}}
      />
      {{#if @controller.issues.length}}
        <IssueList @issues={{@controller.issues}} @selected={{@controller.sel}} @onSelect={{@controller.select}} />
      {{else}}
        <p class="bd-muted bd-list-empty" data-test-no-issues>No issues.</p>
      {{/if}}
      <KeyHints @keys={{LIST_KEYS}} />
    </:list>
    <:pane as |pane Header|>
      {{#let (find @model.issues @controller.sel) as |issue|}}
        {{#if issue}}
          <Header
            @badge={{issue.state}}
            @tone={{if (isOpen issue) "on" "off"}}
            @tabs={{tabs issue}}
            @tab={{@controller.tab}}
            @onTabChange={{@controller.setTab}}
          >
            <:title><span class="bd-mono">{{issue.type}}</span> {{issue.message}}</:title>
            <:actions>
              <IssueResolve @issue={{issue}} />
              <LinkTo @route="issue" @model={{issue.fingerprint}} class="bd-button-link">Open the issue page</LinkTo>
            </:actions>
            <:tab as |tab|>
              {{#if (eq tab "releases")}}
                <dl class="bd-kv" data-test-issue-releases>
                  {{#each issue.releases as |r|}}
                    <dt class="bd-mono">{{r.release}}</dt>
                    <dd><RelativeTime @iso={{r.lastSeen}} /> · first <RelativeTime @iso={{r.firstSeen}} /></dd>
                  {{/each}}
                </dl>
              {{else}}
                <dl class="bd-kv" data-test-issue-summary>
                  <dt>State</dt><dd><span class="bd-pill" data-tone={{if (isOpen issue) "on" "off"}}>{{issue.state}}</span></dd>
                  <dt>Events</dt><dd>{{issue.count}}</dd>
                  <dt>First seen</dt><dd><RelativeTime @iso={{issue.firstSeen}} /></dd>
                  <dt>Last seen</dt><dd><RelativeTime @iso={{issue.lastSeen}} /></dd>
                  <dt>Releases</dt><dd class="bd-mono">{{releases issue}}</dd>
                </dl>
                <IssueTopFrame @fingerprint={{issue.fingerprint}} />
              {{/if}}
            </:tab>
          </Header>
        {{else}}
          <Header @title="Issue" />
          <pane.Body><p class="bd-muted" data-test-no-selection>This issue is not in the list.</p></pane.Body>
        {{/if}}
      {{/let}}
    </:pane>
  </ListInspector>
</template>

const isOpen = (i: Issue) => i.state === 'open'

export default IssuesPage
