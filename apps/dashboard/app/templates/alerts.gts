import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'
import { Alert } from '@ember-joinery/ember'
import type { AlertCondition, AlertRule } from '@benchdog-ts/core'

import type { AlertsView } from '../services/api.ts'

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
const channels = (r: AlertRule) => r.channels.join(', ')
const firing = (view: AlertsView, r: AlertRule) => (view.active[r.id] ?? []).length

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
        <table class="bd-table" aria-label="Rules">
          <thead><tr><th scope="col">Rule</th><th scope="col">When</th><th scope="col">Window</th><th scope="col">Channels</th><th scope="col">Firing</th></tr></thead>
          <tbody>
            {{#each @model.alerts.rules as |r|}}
              <tr>
                <td>{{r.name}} <span class="bd-muted bd-mono">{{r.id}}</span>{{#unless r.enabled}} (off){{/unless}}</td>
                <td>{{conditions r}}</td>
                <td>{{r.windowMinutes}} min</td>
                <td class="bd-mono">{{channels r}}</td>
                <td>{{firing @model.alerts r}}</td>
              </tr>
            {{/each}}
          </tbody>
        </table>
      </section>
    {{else}}
      <p class="bd-muted" data-test-no-rules>No rules yet.</p>
    {{/if}}
    <h2>Channels</h2>
    {{#if @model.alerts.channels.length}}
      <section class="bd-card">
        <table class="bd-table" aria-label="Channels">
          <thead><tr><th scope="col">Channel</th><th scope="col">Kind</th><th scope="col">Target</th></tr></thead>
          <tbody>
            {{#each @model.alerts.channels as |c|}}
              <tr>
                <td>{{c.name}} <span class="bd-muted bd-mono">{{c.id}}</span></td>
                <td>{{c.kind}}</td>
                <td class="bd-mono">{{c.target}}</td>
              </tr>
            {{/each}}
          </tbody>
        </table>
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
