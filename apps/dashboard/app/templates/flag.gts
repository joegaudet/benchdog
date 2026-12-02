import Component from '@glimmer/component'
import { service } from '@ember/service'
import { LinkTo } from '@ember/routing'
import type RouterService from '@ember/routing/router-service'
import type { AuditEntry, Flag } from '@benchdog-ts/core'
import type { References } from '@benchdog-ts/admin-api'

import FlagEditor from '../components/flag-editor.gts'
import AuditTable from '../components/audit-table.gts'
import CodeReferences from '../components/code-references.gts'
import { summarize } from '../summary.ts'
import type { Audience } from '../services/api.ts'
import type SessionService from '../services/session.ts'

interface Signature {
  Args: {
    model: {
      flag: Flag
      etag: string | null
      segments: string[]
      entries: AuditEntry[]
      references: References | null | 'failed'
      audience: Audience | null
    }
  }
}

export default class FlagPage extends Component<Signature> {
  @service declare router: RouterService
  @service declare session: SessionService

  get summary() {
    return summarize(this.args.model.flag)
  }

  get advanced() {
    const { flag } = this.args.model
    const { variations, fallthrough, prerequisites, schedule } = flag
    const rest = { variations, fallthrough, prerequisites, schedule }
    const shown = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined))
    return Object.keys(shown).length ? JSON.stringify(shown, null, 2) : ''
  }

  refresh = () => void this.router.refresh()

  <template>
    <LinkTo class="bd-back" @route="index">
      <svg class="bd-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M12 15 7 10l5-5" /></svg>
      Flags
    </LinkTo>
    <div class="bd-page-header">
      <div>
        <h1 class="bd-mono" data-test-flag-key>{{@model.flag.key}}</h1>
        <p class="bd-subtitle">
          <span class="bd-state bd-state-{{this.summary.tone}}" data-test-state>{{this.summary.text}}</span>
          in {{this.session.environment}}
          {{#if @model.flag.owner}}
            <span aria-hidden="true">·</span>
            <span data-test-flag-owner>owner: {{@model.flag.owner}}</span>
          {{/if}}
        </p>
      </div>
    </div>

    <FlagEditor @flag={{@model.flag}} @etag={{@model.etag}} @segments={{@model.segments}} @audience={{@model.audience}} @onSaved={{this.refresh}} />

    {{#if this.advanced}}
      <section class="bd-section">
        <div class="bd-section-header">
          <h2>Variations, fallthrough and schedule</h2>
          <p class="bd-subtitle">Edit these through the API or the CLI for now.</p>
        </div>
        <pre class="bd-card bd-json" data-test-advanced>{{this.advanced}}</pre>
      </section>
    {{/if}}

    <CodeReferences @flagKey={{@model.flag.key}} @references={{@model.references}} />

    <section class="bd-section">
      <div class="bd-section-header">
        <h2>History</h2>
      </div>
      <AuditTable @entries={{@model.entries}} />
    </section>
  </template>
}
