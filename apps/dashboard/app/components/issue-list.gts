import { LinkTo } from '@ember/routing'
import type { TOC } from '@ember/component/template-only'

import type { Issue } from '../services/api.ts'
import DataGrid from './data-grid.gts'

const time = (iso: unknown) => `${String(iso).slice(0, 10)} ${String(iso).slice(11, 16)}`
const eq = (a: unknown, b: unknown) => a === b

const state = (i: Issue) => i.state
const issueText = (i: Issue) => `${i.type} ${i.message}`
const events = (i: Issue) => i.count
const lastSeen = (i: Issue) => i.lastSeen
const releases = (i: Issue) => i.releases.map(r => r.release).join(', ')

/**
 * The issues: the state, the error type and message (a link to the issue page), the number of
 * events, the last event and the releases.
 */
const IssueList: TOC<{ Element: HTMLElement; Args: { issues: Issue[] } }> = <template>
  <section class="bd-card" role="region" aria-label="Issues" ...attributes>
    <DataGrid @label="Issues" @rows={{@issues}} @rowId={{issueId}} @maxRows={{15}} as |g|>
      {{! The state as a pill with a dot. }}
      <g.Column @id="state" @label="State" @value={{state}} @sortable={{true}} @minSize={{112}}>
        <:cell as |c|><span class="bd-pill" data-tone={{if (eq c.data.state "open") "on" "off"}}>{{c.data.state}}</span></:cell>
      </g.Column>
      {{! The error type and the message: a link to the issue page. }}
      <g.Column @id="issue" @label="Issue" @value={{issueText}} @sortable={{true}} @flex={{4}} @minSize={{240}}>
        <:cell as |c|><LinkTo @route="issue" @model={{c.data.fingerprint}}><span class="bd-mono">{{c.data.type}}</span> {{c.data.message}}</LinkTo></:cell>
      </g.Column>
      <g.Column @id="events" @label="Events" @value={{events}} @sortable={{true}} @align="end" />
      <g.Column @id="last-seen" @label="Last seen" @value={{lastSeen}} @format={{time}} @sortable={{true}} @minSize={{184}} />
      <g.Column @id="releases" @label="Releases" @value={{releases}} @sortable={{true}} @minSize={{120}} @cellKind="cheap">
        <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
      </g.Column>
    </DataGrid>
  </section>
</template>

function issueId(i: Issue) {
  return i.fingerprint
}

export default IssueList
