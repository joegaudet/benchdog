import Component from '@glimmer/component'
import { service } from '@ember/service'
import { LinkTo } from '@ember/routing'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import type { LogRecord } from '@benchdog-ts/core'

import { LogSearch, validateLogSearch } from '../observe.ts'

const time = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 23)}`

/** The body, or for a RUM record with no body (a page view, a web vital), its kind and values. */
const message = (l: LogRecord) => {
  if (l.body) return l.body
  const a = l.attributes
  return [a['benchdog.kind'], a['url.path'], a['web_vital.name'], a['web_vital.value']].filter(Boolean).join(' ')
}

export default class LogsPage extends Component<{ Args: { model: { logs: LogRecord[]; q: string } } }> {
  @service declare router: RouterService
  form = new LogSearch(this.args.model.q)

  search = (m: LogSearch) => {
    this.router.transitionTo('logs', { queryParams: { q: m.q.trim() } })
  }

  <template>
    <div class="bd-page-header">
      <div>
        <h1>Logs</h1>
        <p class="bd-subtitle">The log records of the last 7 days, newest first. A log with a trace links to it.</p>
      </div>
      <LinkTo @route="traces" class="bd-button-link">Search the traces</LinkTo>
    </div>
    <section class="bd-card bd-card-padded bd-narrow">
      <Form @model={{this.form}} @name="log-search" @validator={{validateLogSearch}} @onSubmit={{this.search}} as |f|>
        <f.Field @for="q" @label="Text" @hint="Text in the message, in any letter case. Empty gives all." />
        <f.Submit>Search</f.Submit>
      </Form>
    </section>
    {{#if @model.logs.length}}
      <section class="bd-card">
        <table class="bd-table" aria-label="Logs">
          <thead><tr><th scope="col">Time</th><th scope="col">Level</th><th scope="col">Service</th><th scope="col">Message</th><th scope="col">Trace</th></tr></thead>
          <tbody>
            {{#each @model.logs as |l|}}
              <tr>
                <td>{{time l.timestamp}}</td>
                <td>{{l.severityText}}</td>
                <td>{{l.serviceName}}</td>
                <td>{{message l}}</td>
                <td>
                  {{#if l.traceId}}
                    <LinkTo @route="trace" @model={{l.traceId}} aria-label="Trace of {{message l}}">trace</LinkTo>
                  {{/if}}
                </td>
              </tr>
            {{/each}}
          </tbody>
        </table>
      </section>
    {{else}}
      <p class="bd-muted" data-test-no-logs>No logs match.</p>
    {{/if}}
  </template>
}
