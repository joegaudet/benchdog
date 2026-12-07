import type { TOC } from '@ember/component/template-only'
import { concat, hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import { Alert } from '@ember-joinery/ember'
import type { AlertCondition, AlertRule } from '@benchdog-ts/core'

import DataGrid from './data-grid.gts'
import type { AlertsView } from '../services/api.ts'

export type AlertChannelView = AlertsView['channels'][number]

export const describeCondition = (c: AlertCondition): string => {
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
export const conditions = (r: AlertRule) => r.conditions.map(describeCondition).join(', or ')

/** A rule, with the number of its signals that fire now. */
interface RuleRow extends AlertRule {
  firing: number
}
const ruleRows = (view: AlertsView): RuleRow[] =>
  view.rules.map(r => ({ ...r, firing: (view.active[r.id] ?? []).length }))

const ruleName = (r: RuleRow) => r.name
const windowMinutes = (r: RuleRow) => r.windowMinutes
const minutes = (v: unknown) => `${String(v)} min`
const ruleChannels = (r: RuleRow) => r.channels.join(', ')
const firing = (r: RuleRow) => r.firing
const channelName = (c: AlertChannelView) => c.name
const kind = (c: AlertChannelView) => c.kind
const target = (c: AlertChannelView) => c.target
/** A rule and a channel can have the same id, so the selection has a prefix. */
const ruleId = (r: { id: string }) => `rule:${r.id}`
const channelId = (c: { id: string }) => `channel:${c.id}`

/** The selection ids of the rules and the channels, in list order. */
export const alertIds = (view: AlertsView | null) =>
  view ? [...view.rules.map(ruleId), ...view.channels.map(channelId)] : []

/** `selected` for the row in the inspector. */
const toneOf = (id: (row: { id: string }) => string, selected: string) => (row: { id: string }) =>
  selected && id(row) === selected ? 'selected' : undefined

/**
 * The rules and the channels of the Alerts page. The name of a row is a link that selects it (FR-1
 * of the console PRD). The Alerts page and the two "New" pages show this list.
 */
const AlertLists: TOC<{
  Args: { alerts: AlertsView | null; selected: string; onSelect: (id: string) => void }
}> = <template>
  <div class="bd-page-header">
    <div>
      <h1>Alerts</h1>
      <p class="bd-subtitle">A rule sends an alert to its channels once for each new signal: a new or regressed issue, a threshold, or a harmful guardrail. Run POST /observe/alerts/check from cron.</p>
    </div>
    {{#if @alerts}}
      <LinkTo @route="new-alert-channel" class="bd-button-link">New channel</LinkTo>
      <LinkTo @route="new-alert-rule" class="bd-button-link">New rule</LinkTo>
    {{/if}}
  </div>
  {{#if @alerts}}
    <h2>Rules</h2>
    {{#if @alerts.rules.length}}
      <section class="bd-card">
        <DataGrid @label="Rules" @rows={{ruleRows @alerts}} @rowId={{ruleId}} @onRowActivate={{@onSelect}} @rowTone={{toneOf ruleId @selected}} as |g|>
          {{! The name (a link that selects the rule), the ID in the mono font, and "(off)" for a rule that is off. }}
          <g.Column @id="rule" @label="Rule" @value={{ruleName}} @sortable={{true}} @flex={{2}} @minSize={{200}}>
            <:cell as |c|><span><LinkTo @route="alerts" @query={{hash sel=(concat "rule:" c.data.id)}}>{{c.data.name}}</LinkTo> <span class="bd-muted bd-mono">{{c.data.id}}</span>{{#unless c.data.enabled}} (off){{/unless}}</span></:cell>
          </g.Column>
          <g.Column @id="when" @label="When" @value={{conditions}} @sortable={{true}} @flex={{3}} @minSize={{240}} />
          <g.Column @id="window" @label="Window" @value={{windowMinutes}} @format={{minutes}} @sortable={{true}} @align="end" @minSize={{88}} />
          <g.Column @id="channels" @label="Channels" @value={{ruleChannels}} @sortable={{true}} @minSize={{112}} @cellKind="cheap">
            <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
          </g.Column>
          <g.Column @id="firing" @label="Firing" @value={{firing}} @sortable={{true}} @align="end" @minSize={{80}} />
        </DataGrid>
      </section>
    {{else}}
      <p class="bd-muted" data-test-no-rules>No rules yet.</p>
    {{/if}}
    <h2>Channels</h2>
    {{#if @alerts.channels.length}}
      <section class="bd-card">
        <DataGrid @label="Channels" @rows={{@alerts.channels}} @rowId={{channelId}} @onRowActivate={{@onSelect}} @rowTone={{toneOf channelId @selected}} as |g|>
          <g.Column @id="channel" @label="Channel" @value={{channelName}} @sortable={{true}} @flex={{2}} @minSize={{200}}>
            <:cell as |c|><span><LinkTo @route="alerts" @query={{hash sel=(concat "channel:" c.data.id)}}>{{c.data.name}}</LinkTo> <span class="bd-muted bd-mono">{{c.data.id}}</span></span></:cell>
          </g.Column>
          <g.Column @id="kind" @label="Kind" @value={{kind}} @sortable={{true}} />
          <g.Column @id="target" @label="Target" @value={{target}} @sortable={{true}} @flex={{3}} @minSize={{240}} @cellKind="cheap">
            <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
          </g.Column>
        </DataGrid>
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

export default AlertLists
