import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'
import { Alert, Badge } from '@ember-joinery/ember'
import type { AuditEntry, ChainResult } from '@benchdog-ts/core'

import AuditTable from '../components/audit-table.gts'
import JsonTree from '../components/json-tree.gts'
import ListInspector from '../components/list-inspector.gts'
import type AuditController from '../controllers/audit.ts'

const problem = (v: ChainResult) => (v.valid ? '' : `Entry ${v.seq}: ${v.error}.`)
const ids = (entries: AuditEntry[]) => entries.map(e => String(e.seq))
const find = (entries: AuditEntry[], seq: string) => entries.find(e => String(e.seq) === seq)
const when = (at: string) => at.replace('T', ' ').replace('Z', ' UTC')

/** The audit log, with the selected entry in the inspector (the console workspace PRD, WI-6). */
const AuditPage: TOC<{
  Args: { model: { entries: AuditEntry[]; verification: ChainResult }; controller: AuditController }
}> = <template>
  <ListInspector
    @label="Audit entry"
    @selected={{@controller.sel}}
    @ids={{ids @model.entries}}
    @onSelect={{@controller.select}}
    @onClose={{@controller.close}}
  >
    <:list>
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
      <AuditTable @entries={{@model.entries}} @showFlag={{true}} @route="audit" @selected={{@controller.sel}} />
    </:list>
    <:pane as |pane|>
      {{#let (find @model.entries @controller.sel) as |entry|}}
        {{#if entry}}
          <pane.Header>
            <pane.Title>Entry {{entry.seq}}: {{entry.action}}</pane.Title>
          </pane.Header>
          <pane.Body class="bd-inspector-body">
            <dl class="bd-kv">
              <dt>When</dt><dd>{{when entry.at}}</dd>
              <dt>Who</dt><dd>{{if entry.actor.name entry.actor.name entry.actor.id}} <span class="bd-muted bd-mono">{{entry.actor.id}}</span></dd>
              <dt>Action</dt><dd><Badge @variant="secondary">{{entry.action}}</Badge></dd>
              {{#if entry.flag}}<dt>Flag</dt><dd class="bd-mono" data-test-audit-object>{{entry.flag}}</dd>{{/if}}
              {{#if entry.segment}}<dt>Segment</dt><dd class="bd-mono" data-test-audit-object>{{entry.segment}}</dd>{{/if}}
              <dt>Reason</dt><dd>{{entry.reason}}</dd>
              <dt>Source</dt><dd>{{entry.source}}</dd>
              <dt>Hash</dt><dd class="bd-mono bd-wrap">{{entry.hash}}</dd>
            </dl>
            {{#if entry.before}}
              <h3>Before</h3>
              <div data-test-audit-before><JsonTree @value={{entry.before}} @name="before" /></div>
            {{/if}}
            {{#if entry.after}}
              <h3>After</h3>
              <div data-test-audit-after><JsonTree @value={{entry.after}} @name="after" /></div>
            {{/if}}
            {{#if entry.flag}}
              <LinkTo @route="flag" @model={{entry.flag}} class="bd-button-link">Open the flag page</LinkTo>
            {{/if}}
          </pane.Body>
        {{else}}
          <pane.Header><pane.Title>Audit entry</pane.Title></pane.Header>
          <pane.Body><p class="bd-muted" data-test-no-selection>This entry is not in the list.</p></pane.Body>
        {{/if}}
      {{/let}}
    </:pane>
  </ListInspector>
</template>

export default AuditPage
