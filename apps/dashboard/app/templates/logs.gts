import Component from '@glimmer/component'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { LinkTo } from '@ember/routing'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import { codeOrigin } from '@benchdog-ts/core'
import type { CodeHostKind, LogRecord } from '@benchdog-ts/core'

import DataGrid from '../components/data-grid.gts'
import CodeLink from '../components/code-link.gts'
import ListInspector from '../components/list-inspector.gts'
import LevelColumn from '../components/log-level.gts'
import LogDetail, { logMessage } from '../components/log-detail.gts'
import { releaseCodeOf } from '../code-links.ts'
import type { StoredReleaseCode } from '../code-links.ts'
import { LogSearch, validateLogSearch } from '../observe.ts'
import type LogsController from '../controllers/logs.ts'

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
const rowKeys = (logs: LogRecord[]) => logs.map(rowKey)
/** A link in a row goes to its own page: it does not also select the row. */
const keepRow = (event: Event) => event.stopPropagation()

interface Model {
  logs: LogRecord[]
  q: string
  code: { releases: StoredReleaseCode[]; codeHosts: Record<string, CodeHostKind> } | null
}

/** The logs, with the selected record in the inspector (FR-17, and FR-1 of the console PRD). */
export default class LogsPage extends Component<{ Args: { model: Model; controller: LogsController } }> {
  /** `selected` for the row of the record in the inspector. */
  tone = (l: LogRecord) => (l === this.selected ? 'selected' : undefined)

  /** The selected record. */
  get selected(): LogRecord | null {
    const sel = this.args.controller.sel
    return (sel && this.args.model.logs.find((l, i) => rowKey(l, i) === sel)) || null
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
    // The keys of the rows change with the search, so it closes the inspector.
    this.router.transitionTo('logs', { queryParams: { q: m.q.trim(), sel: '' } })
  }

  <template>
    <ListInspector
      @label="Log record"
      @selected={{@controller.sel}}
      @ids={{rowKeys @model.logs}}
      @onSelect={{@controller.select}}
      @onClose={{@controller.close}}
    >
      <:list>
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
          <section class="bd-card">
            <DataGrid @label="Logs" @rows={{@model.logs}} @rowId={{rowKey}} @maxRows={{15}} @onRowActivate={{@controller.select}} @rowTone={{this.tone}} as |g|>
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
                    <LinkTo @route="trace" @model={{c.data.traceId}} aria-label="Trace of {{message c.data}}" {{on "click" keepRow}}>trace</LinkTo>
                  {{/if}}
                </:cell>
              </g.Column>
            </DataGrid>
          </section>
        {{else}}
          <p class="bd-muted" data-test-no-logs>No logs match.</p>
        {{/if}}
      </:list>
      <:pane as |pane|>
        {{#if this.selected}}
          <pane.Header>
            <pane.Title><span class="bd-mono" data-test-log-title>{{logMessage this.selected}}</span></pane.Title>
          </pane.Header>
          <pane.Body class="bd-inspector-body">
            <LogDetail @record={{this.selected}} @releaseCode={{this.selectedCode}} @hosts={{this.hosts}} />
          </pane.Body>
        {{else}}
          <pane.Header><pane.Title>Log record</pane.Title></pane.Header>
          <pane.Body><p class="bd-muted" data-test-no-selection>This record is not in the list.</p></pane.Body>
        {{/if}}
      </:pane>
    </ListInspector>
  </template>
}
