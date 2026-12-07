import Component from '@glimmer/component'
import { service } from '@ember/service'
import { LinkTo } from '@ember/routing'
import type RouterService from '@ember/routing/router-service'
import { tracked } from '@glimmer/tracking'
import { Form } from '@ember-formwright/ember'
import { codeOrigin } from '@benchdog-ts/core'
import type { CodeHostKind, LogRecord } from '@benchdog-ts/core'

import DataGrid from '../components/data-grid.gts'
import CodeLink from '../components/code-link.gts'
import LevelColumn from '../components/log-level.gts'
import LogDetail, { logMessage } from '../components/log-detail.gts'
import { releaseCodeOf } from '../code-links.ts'
import type { StoredReleaseCode } from '../code-links.ts'
import { LogSearch, validateLogSearch } from '../observe.ts'

const time = (iso: unknown) => `${String(iso).slice(0, 10)} ${String(iso).slice(11, 23)}`

/**
 * The body; for an error record with no body, its exception; for a RUM record with no body (a
 * page view, a web vital), its kind and values.
 */
const message = (l: LogRecord) => {
  if (l.body) return l.body
  const a = l.attributes
  if (a['exception.type']) return logMessage(l)
  return [a['benchdog.kind'], a['url.path'], a['web_vital.name'], a['web_vital.value']].filter(Boolean).join(' ')
}

const timestamp = (l: LogRecord) => l.timestamp
const serviceName = (l: LogRecord) => l.serviceName
const hasTrace = (l: LogRecord) => (l.traceId ? 'trace' : '')
/** The code of a record as text, for the sort: `<file>:<line>`. */
const codeText = (l: LogRecord) => {
  const o = codeOrigin(l.attributes)
  return o ? `${o.file}${o.line ? `:${o.line}` : ''}` : ''
}
const origin = (l: LogRecord) => codeOrigin(l.attributes)
const rowKey = (l: LogRecord, index: number) => `${l.timestamp}/${l.spanId}/${index}`

interface Model {
  logs: LogRecord[]
  q: string
  code: { releases: StoredReleaseCode[]; codeHosts: Record<string, CodeHostKind> } | null
}

export default class LogsPage extends Component<{ Args: { model: Model } }> {
  /** The selected record (FR-17). */
  @tracked selected: LogRecord | null = null

  select = (id: string) => {
    this.selected = this.args.model.logs.find((l, i) => rowKey(l, i) === id) ?? null
  }

  releaseCode = (l: LogRecord) => releaseCodeOf(this.args.model.code?.releases ?? [], l.serviceName, l.resource)

  get hosts() {
    return this.args.model.code?.codeHosts ?? {}
  }

  get selectedCode() {
    return this.selected ? this.releaseCode(this.selected) : null
  }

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
        <f.Field @for="q" @label="Text" @hint="Text in the message, in any letter case, and the fields trace:<id>, span:<id> and code:<file>[:<line>]. Empty gives all." />
        <f.Submit>Search</f.Submit>
      </Form>
    </section>
    {{#if @model.logs.length}}
      <div class="bd-logs-split">
      <section class="bd-card">
        <DataGrid @label="Logs" @rows={{@model.logs}} @rowId={{rowKey}} @maxRows={{15}} @onRowActivate={{this.select}} as |g|>
          <g.Column @id="time" @label="Time" @value={{timestamp}} @format={{time}} @sortable={{true}} @minSize={{240}} />
          <LevelColumn @g={{g}} />
          <g.Column @id="service" @label="Service" @value={{serviceName}} @sortable={{true}} @minSize={{112}} />
          <g.Column @id="message" @label="Message" @value={{message}} @sortable={{true}} @flex={{4}} @minSize={{240}} />
          {{! The line of code that wrote the record (FR-17). }}
          <g.Column @id="code" @label="Code" @value={{codeText}} @sortable={{true}} @flex={{2}} @minSize={{200}}>
            <:cell as |c|>
              {{#let (origin c.data) as |o|}}
                {{#if o}}<CodeLink @file={{o.file}} @line={{o.line}} @release={{this.releaseCode c.data}} @hosts={{this.hosts}} />{{/if}}
              {{/let}}
            </:cell>
          </g.Column>
          {{! A link to the trace of the log, if it has one. }}
          <g.Column @id="trace" @label="Trace" @value={{hasTrace}} @flex={{0}} @minSize={{72}}>
            <:cell as |c|>
              {{#if c.data.traceId}}
                <LinkTo @route="trace" @model={{c.data.traceId}} aria-label="Trace of {{message c.data}}">trace</LinkTo>
              {{/if}}
            </:cell>
          </g.Column>
        </DataGrid>
      </section>
      {{#if this.selected}}
        <LogDetail @record={{this.selected}} @releaseCode={{this.selectedCode}} @hosts={{this.hosts}} />
      {{/if}}
      </div>
    {{else}}
      <p class="bd-muted" data-test-no-logs>No logs match.</p>
    {{/if}}
  </template>
}
