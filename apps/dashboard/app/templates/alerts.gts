import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'
import { Alert } from '@ember-joinery/ember'
import type { GridRow, LatticeCellSignature } from '@ember-lattice/ember'
import type { AlertCondition, AlertRule } from '@benchdog-ts/core'

import DataGrid from '../components/data-grid.gts'
import type { DataColumn } from '../components/data-grid.gts'
import type { AlertsView } from '../services/api.ts'

type AlertChannelView = AlertsView['channels'][number]

const describe = (c: AlertCondition): string => {
  switch (c.kind) {
    case 'issue.new':
      return 'a new issue'
    case 'issue.regressed':
      return 'an issue regressed'
    case 'errors':
      return `errors > ${c.threshold}`
    case 'latency':
      return `p95${c.span ? ` of ${c.span}` : ''} > ${c.thresholdMs} ms`
    case 'vital':
      return `p75 ${c.name} > ${c.threshold}`
    case 'guardrail':
      return 'a guardrail is harmful'
  }
}
const conditions = (r: AlertRule) => r.conditions.map(describe).join(', or ')
const rule = (row: GridRow) => row.original as RuleRow
const channel = (row: GridRow) => row.original as AlertChannelView

/** A rule, with the number of its signals that fire now. */
interface RuleRow extends AlertRule {
  firing: number
}
const ruleRows = (view: AlertsView): RuleRow[] =>
  view.rules.map(r => ({ ...r, firing: (view.active[r.id] ?? []).length }))

/** The name, the ID in the mono font, and "(off)" for a rule that is off. */
const RuleCell: TOC<LatticeCellSignature> = <template>
  {{#let (rule @row) as |r|}}<span>{{r.name}} <span class="bd-muted bd-mono">{{r.id}}</span>{{#unless r.enabled}} (off){{/unless}}</span>{{/let}}
</template>

const ChannelCell: TOC<LatticeCellSignature> = <template>
  {{#let (channel @row) as |c|}}<span>{{c.name}} <span class="bd-muted bd-mono">{{c.id}}</span></span>{{/let}}
</template>

const ruleColumns: DataColumn<RuleRow>[] = [
  { id: 'rule', header: 'Rule', value: r => r.name, cell: RuleCell, flex: 2, minSize: 200 },
  { id: 'when', header: 'When', value: conditions, flex: 3, minSize: 240 },
  { id: 'window', header: 'Window', value: r => r.windowMinutes, format: v => `${String(v)} min`, align: 'end', minSize: 88 },
  { id: 'channels', header: 'Channels', value: r => r.channels.join(', '), mono: true, minSize: 112 },
  { id: 'firing', header: 'Firing', value: r => r.firing, align: 'end', minSize: 80 },
]

const channelColumns: DataColumn<AlertChannelView>[] = [
  { id: 'channel', header: 'Channel', value: c => c.name, cell: ChannelCell, flex: 2, minSize: 200 },
  { id: 'kind', header: 'Kind', value: c => c.kind },
  { id: 'target', header: 'Target', value: c => c.target, mono: true, flex: 3, minSize: 240 },
]
const byId = (x: { id: string }) => x.id

const AlertsPage: TOC<{ Args: { model: { alerts: AlertsView | null } } }> = <template>
  <div class="bd-page-header">
    <div>
      <h1>Alerts</h1>
      <p class="bd-subtitle">A rule sends an alert to its channels once for each new signal: a new or regressed issue, a threshold, or a harmful guardrail. Run POST /observe/alerts/check from cron.</p>
    </div>
    {{#if @model.alerts}}
      <LinkTo @route="new-alert-channel" class="bd-button-link">New channel</LinkTo>
      <LinkTo @route="new-alert-rule" class="bd-button-link">New rule</LinkTo>
    {{/if}}
  </div>
  {{#if @model.alerts}}
    <h2>Rules</h2>
    {{#if @model.alerts.rules.length}}
      <section class="bd-card">
        <DataGrid @label="Rules" @rows={{ruleRows @model.alerts}} @columns={{ruleColumns}} @rowId={{byId}} />
      </section>
    {{else}}
      <p class="bd-muted" data-test-no-rules>No rules yet.</p>
    {{/if}}
    <h2>Channels</h2>
    {{#if @model.alerts.channels.length}}
      <section class="bd-card">
        <DataGrid @label="Channels" @rows={{@model.alerts.channels}} @columns={{channelColumns}} @rowId={{byId}} />
      </section>
    {{else}}
      <p class="bd-muted" data-test-no-channels>No channels yet.</p>
    {{/if}}
  {{else}}
    <Alert data-test-no-config as |a|>
      <a.Title>This backend does not keep the Observe config</a.Title>
      <a.Description>Give createAdminApi an observeConfig store (see the guide, Observe).</a.Description>
    </Alert>
  {{/if}}
</template>

export default AlertsPage
