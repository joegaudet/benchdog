import type { TOC } from '@ember/component/template-only'
import Component from '@glimmer/component'
import { service } from '@ember/service'
import { LinkTo } from '@ember/routing'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import type { LogRecord } from '@benchdog-ts/core'
import type { GridRow, LatticeCellSignature } from '@ember-lattice/ember'

import DataGrid from '../components/data-grid.gts'
import type { DataColumn } from '../components/data-grid.gts'
import { levelColumn } from '../components/log-level.gts'
import { LogSearch, validateLogSearch } from '../observe.ts'

const time = (iso: unknown) => `${String(iso).slice(0, 10)} ${String(iso).slice(11, 23)}`
const record = (row: GridRow) => row.original as LogRecord

/** The body, or for a RUM record with no body (a page view, a web vital), its kind and values. */
const message = (l: LogRecord) => {
  if (l.body) return l.body
  const a = l.attributes
  return [a['benchdog.kind'], a['url.path'], a['web_vital.name'], a['web_vital.value']].filter(Boolean).join(' ')
}

/** A link to the trace of the log, if it has one. */
const TraceCell: TOC<LatticeCellSignature> = <template>
  {{#let (record @row) as |l|}}
    {{#if l.traceId}}
      <LinkTo @route="trace" @model={{l.traceId}} aria-label="Trace of {{message l}}">trace</LinkTo>
    {{/if}}
  {{/let}}
</template>

const columns: DataColumn<LogRecord>[] = [
  { id: 'time', header: 'Time', value: l => l.timestamp, format: time, minSize: 240 },
  levelColumn,
  { id: 'service', header: 'Service', value: l => l.serviceName, minSize: 112 },
  { id: 'message', header: 'Message', value: message, flex: 4, minSize: 240 },
  { id: 'trace', header: 'Trace', value: l => (l.traceId ? 'trace' : ''), cell: TraceCell, sort: false, flex: 0, minSize: 72 },
]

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
        <DataGrid @label="Logs" @rows={{@model.logs}} @columns={{columns}} @maxRows={{15}} />
      </section>
    {{else}}
      <p class="bd-muted" data-test-no-logs>No logs match.</p>
    {{/if}}
  </template>
}
