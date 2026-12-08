import type { TOC } from '@ember/component/template-only'
import { Alert } from '@ember-joinery/ember'
import type { AuditEntry, ChainResult } from '@benchdog-ts/core'

import AuditTable from '../components/audit-table.gts'
import PageToolbar from '../components/page-toolbar.gts'

const problem = (v: ChainResult) => (v.valid ? '' : `Entry ${v.seq}: ${v.error}.`)

const AuditPage: TOC<{ Args: { model: { entries: AuditEntry[]; verification: ChainResult } } }> = <template>
  <PageToolbar @title="Audit log" @sub="every change, in order, with who made it and why" />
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
