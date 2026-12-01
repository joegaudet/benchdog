import type { TOC } from '@ember/component/template-only'
import { Alert } from '@ember-joinery/ember'
import type { AuditEntry, ChainResult } from '@benchdog-ts/core'

import AuditTable from '../components/audit-table.gts'

const problem = (v: ChainResult) => (v.valid ? '' : `Entry ${v.seq}: ${v.error}.`)

const AuditPage: TOC<{ Args: { model: { entries: AuditEntry[]; verification: ChainResult } } }> = <template>
  <div class="bd-page-header">
    <div>
      <h1>Audit log</h1>
      <p class="bd-subtitle">Every change, in order, with who made it and why.</p>
    </div>
  </div>
  {{#if @model.verification.valid}}
    <Alert data-test-chain="valid" as |a|>
      <a.Title>The hash chain is valid</a.Title>
      <a.Description>No entry changed after it was written.</a.Description>
    </Alert>
  {{else}}
    <Alert @variant="destructive" data-test-chain="invalid" as |a|>
      <a.Title>The hash chain is broken</a.Title>
      <a.Description>{{problem @model.verification}}</a.Description>
    </Alert>
  {{/if}}
  <AuditTable @entries={{@model.entries}} @showFlag={{true}} />
</template>

export default AuditPage
