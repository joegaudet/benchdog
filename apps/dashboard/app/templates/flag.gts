import Component from '@glimmer/component'
import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'
import type { AuditEntry, Flag } from '@benchdog-ts/core'
import type { References } from '@benchdog-ts/admin-api'

import FlagEditor from '../components/flag-editor.gts'
import AuditTable from '../components/audit-table.gts'
import CodeReferences from '../components/code-references.gts'
import type FlagController from '../controllers/flag.ts'
import type { Audience } from '../services/api.ts'

interface Signature {
  Args: {
    model: {
      flag: Flag
      etag: string | null
      segments: string[]
      entries: AuditEntry[]
      references: References | null | 'failed'
      audience: Audience | null
      pending: number
    }
    controller: FlagController
  }
}

/**
 * The flag page, with the header and the tabs of the A-R1-Flag board (WI-10 of the console
 * workspace PRD): Targeting, Variations, Schedule, Code references and History.
 */
export default class FlagPage extends Component<Signature> {
  @service declare router: RouterService

  /** `Code references · 2`, or no count when the host has no references. */
  get codeLabel() {
    const { references, flag } = this.args.model
    if (!references || references === 'failed') return 'Code references'
    return `Code references · ${references.references[flag.key]?.length ?? 0}`
  }

  refresh = () => void this.router.refresh()

  <template>
    <FlagEditor
      @flag={{@model.flag}}
      @etag={{@model.etag}}
      @segments={{@model.segments}}
      @audience={{@model.audience}}
      @onSaved={{this.refresh}}
      @pending={{@model.pending}}
      @codeLabel={{this.codeLabel}}
      @tab={{@controller.tab}}
      @onTabChange={{@controller.setTab}}
    >
      <:code><CodeReferences @flagKey={{@model.flag.key}} @references={{@model.references}} /></:code>
      <:history>
        <section class="bd-section">
          <div class="bd-section-header"><h2>History</h2></div>
          <AuditTable @entries={{@model.entries}} />
        </section>
      </:history>
    </FlagEditor>
  </template>
}
