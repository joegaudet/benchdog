import type { TOC } from '@ember/component/template-only'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'

import IssueList from '../components/issue-list.gts'
import type { Issue } from '../services/api.ts'

const STATES = [
  { state: '', label: 'All' },
  { state: 'open', label: 'Open' },
  { state: 'regressed', label: 'Regressed' },
  { state: 'resolved', label: 'Resolved' },
  { state: 'ignored', label: 'Ignored' },
]

const IssuesPage: TOC<{ Args: { model: { issues: Issue[]; state: string } } }> = <template>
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
    <IssueList @issues={{@model.issues}} />
  {{else}}
    <p class="bd-muted" data-test-no-issues>No issues.</p>
  {{/if}}
</template>

export default IssuesPage
