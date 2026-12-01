import Component from '@glimmer/component'
import { service } from '@ember/service'
import { LinkTo } from '@ember/routing'
import type RouterService from '@ember/routing/router-service'
import type { AuditEntry, Flag } from '@benchdog-ts/core'

import FlagEditor from '../components/flag-editor.gts'
import AuditTable from '../components/audit-table.gts'
import { summarize } from '../summary.ts'
import type SessionService from '../services/session.ts'

interface Signature {
  Args: { model: { flag: Flag; etag: string | null; entries: AuditEntry[] } }
}

export default class FlagPage extends Component<Signature> {
  @service declare router: RouterService
  @service declare session: SessionService

  get summary() {
    return summarize(this.args.model.flag)
  }

  get advanced() {
    const { flag } = this.args.model
    const { variations, rules, fallthrough, prerequisites, schedule, gates } = flag
    const rest = { variations, rules, fallthrough, prerequisites, schedule, expression: gates?.expression }
    const shown = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined))
    return Object.keys(shown).length ? JSON.stringify(shown, null, 2) : ''
  }

  refresh = () => void this.router.refresh()

  <template>
    <p><LinkTo @route="index">← Flags</LinkTo></p>
    <h1 data-test-flag-key>{{@model.flag.key}}</h1>
    <p class="bd-state bd-state-{{this.summary.tone}}" data-test-state>{{this.summary.text}}</p>

    <FlagEditor @flag={{@model.flag}} @etag={{@model.etag}} @onSaved={{this.refresh}} />

    {{#if this.advanced}}
      <h2>Variations, rules and schedule</h2>
      <p>Edit these through the API or the CLI for now.</p>
      <pre class="bd-json" data-test-advanced>{{this.advanced}}</pre>
    {{/if}}

    <h2>History</h2>
    <AuditTable @entries={{@model.entries}} />
  </template>
}
