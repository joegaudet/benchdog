import { LinkTo } from '@ember/routing'
import type { TOC } from '@ember/component/template-only'

import type { Issue } from '../services/api.ts'

const time = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)}`
const eq = (a: unknown, b: unknown) => a === b
const releases = (issue: Issue) => issue.releases.map(r => r.release).join(', ')

/**
 * The issues: the state, the error type and message (a link to the issue page), the number of
 * events, the last event and the releases.
 */
const IssueList: TOC<{ Element: HTMLElement; Args: { issues: Issue[] } }> = <template>
  <section class="bd-card" role="region" aria-label="Issues" ...attributes>
    <table class="bd-table" aria-label="Issues">
      <thead>
        <tr><th scope="col">State</th><th scope="col">Issue</th><th scope="col">Events</th><th scope="col">Last seen</th><th scope="col">Releases</th></tr>
      </thead>
      <tbody>
        {{#each @issues as |i|}}
          <tr>
            <td><span class="bd-pill" data-tone={{if (eq i.state "open") "on" "off"}}>{{i.state}}</span></td>
            <td><LinkTo @route="issue" @model={{i.fingerprint}}><span class="bd-mono">{{i.type}}</span> {{i.message}}</LinkTo></td>
            <td>{{i.count}}</td>
            <td>{{time i.lastSeen}}</td>
            <td class="bd-mono">{{releases i}}</td>
          </tr>
        {{/each}}
      </tbody>
    </table>
  </section>
</template>

export default IssueList
