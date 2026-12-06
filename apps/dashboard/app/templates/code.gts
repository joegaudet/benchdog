import type { TOC } from '@ember/component/template-only'
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import type { CodeFile, CodeHostKind, CodeLine } from '@benchdog-ts/core'

import CodeLineDetail from '../components/code-line-detail.gts'
import DataGrid from '../components/data-grid.gts'
import Segmented from '../components/segmented.gts'
import type { StoredReleaseCode } from '../code-links.ts'
import type CodeController from '../controllers/code.ts'

interface Model {
  files?: CodeFile[]
  file?: string
  service?: string
  lines?: CodeLine[]
  days: number
  code: { releases: StoredReleaseCode[]; codeHosts: Record<string, CodeHostKind> } | null
}

const RANGES = [
  { value: '1', label: '1 day' },
  { value: '7', label: '7 days' },
  { value: '14', label: '14 days' },
]

const fileOf = (f: CodeFile) => f.file
const serviceOf = (f: CodeFile) => f.service
const errors = (f: { errors: number }) => f.errors
const spans = (f: { spans: number }) => f.spans
const logCount = (f: CodeFile) => f.logs
const fileId = (f: CodeFile) => `${f.service}/${f.file}`
const lineOf = (l: CodeLine) => l.line
const fnOf = (l: CodeLine) => l.function
const p95 = (l: CodeLine) => l.p95Ms
const p95Text = (value: unknown) => (Number(value) > 0 ? `${Math.round(Number(value))} ms` : '')
const lineId = (l: CodeLine) => String(l.line)
const logsText = (l: CodeLine) =>
  Object.entries(l.logs)
    .map(([level, n]) => `${level} ${n}`)
    .join(' ')

/** A search of the Code page: a file, or `file:line`. A search is not a write: no reason. */
class CodeSearch {
  @tracked target: string
  constructor(target: string) {
    this.target = target
  }
}

const validateCodeSearch = (m: CodeSearch): Record<string, string[]> =>
  m.target.trim() ? {} : { target: ['Type a file, or a file and a line (app/services/payment_service.rb:27).'] }

/**
 * The Code page (FR-18): from code to telemetry. With no file, the files with telemetry in the
 * range, the most errors first. With a file, each line with telemetry: its spans and p95, its
 * errors and issues, and its logs by level. A selected line shows its newest issue, trace and
 * replay, and the context lines of its newest error. Benchdog never reads the repository (DEC-4).
 */
class CodeView extends Component<{ Args: { model: Model; controller: CodeController } }> {
  @service declare router: RouterService
  form = new CodeSearch(this.args.controller.file ? `${this.args.controller.file}${this.args.controller.line ? `:${this.args.controller.line}` : ''}` : '')

  get selected(): CodeLine | undefined {
    const line = Number(this.args.controller.line)
    return this.args.model.lines?.find(l => l.line === line)
  }

  get command() {
    const file = this.args.model.file ?? this.args.controller.file
    if (!file) return 'benchdog code <file>[:<line>]'
    return `benchdog code ${file}${this.selected ? `:${this.selected.line}` : ''}`
  }

  get releaseCode() {
    const stored = this.args.model.code?.releases ?? []
    return stored.find(r => r.service === this.args.model.service) ?? null
  }

  get hosts() {
    return this.args.model.code?.codeHosts ?? {}
  }

  search = (m: CodeSearch) => {
    const match = /^(.*?)(?::(\d+))?$/.exec(m.target.trim())
    this.router.transitionTo('code', { queryParams: { file: match?.[1] ?? '', line: match?.[2] ?? '' } })
  }

  setRange = (days: string) => {
    this.args.controller.days = days
  }

  openFile = (id: string) => {
    const file = this.args.model.files?.find(f => fileId(f) === id)?.file
    if (file) this.router.transitionTo('code', { queryParams: { file, line: '' } })
  }

  selectLine = (id: string) => {
    this.args.controller.line = id
  }

  <template>
    <div class="bd-page-header">
      <div>
        <h1>Code</h1>
        <p class="bd-subtitle">The spans, errors and logs of a file or a line of code, in the last {{@model.days}} days. The SDKs record where each one starts.</p>
      </div>
      <Segmented aria-label="Range" @value={{@controller.days}} @options={{RANGES}} @onChange={{this.setRange}} />
    </div>
    <section class="bd-card bd-card-padded bd-narrow">
      <Form @model={{this.form}} @name="code-search" @validator={{validateCodeSearch}} @onSubmit={{this.search}} as |f|>
        <f.Field @for="target" @label="File or line" @placeholder="app/services/payment_service.rb:27" @hint="A path in the repository, or the end of a path." />
        <f.Submit>Show the telemetry</f.Submit>
      </Form>
      <p class="bd-muted">In a terminal: <code class="bd-mono" data-test-code-command>{{this.command}}</code></p>
    </section>

    {{#if @model.file}}
      <h2 class="bd-mono">{{@model.file}} {{#if @model.service}}<span class="bd-muted">· {{@model.service}}</span>{{/if}}</h2>
      {{#if @model.lines.length}}
        <div class="bd-logs-split">
          <section class="bd-card">
            <DataGrid @label="Lines" @rows={{@model.lines}} @rowId={{lineId}} @maxRows={{15}} @onRowActivate={{this.selectLine}} as |g|>
              <g.Column @id="line" @label="Line" @value={{lineOf}} @sortable={{true}} @align="end" @minSize={{72}}>
                <:cell as |c|><a href="#/code?file={{@model.file}}&line={{c.data.line}}" class="bd-mono" data-test-code-line={{c.data.line}} {{on "click" (fn this.lineClick c.data.line)}}>{{c.data.line}}</a></:cell>
              </g.Column>
              <g.Column @id="function" @label="Function" @value={{fnOf}} @sortable={{true}} @flex={{3}} @minSize={{180}} @cellKind="cheap">
                <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
              </g.Column>
              <g.Column @id="spans" @label="Spans" @value={{spans}} @sortable={{true}} @align="end" @minSize={{72}} />
              <g.Column @id="p95" @label="p95" @value={{p95}} @format={{p95Text}} @sortable={{true}} @align="end" @minSize={{80}} />
              <g.Column @id="errors" @label="Errors" @value={{errors}} @sortable={{true}} @align="end" @minSize={{72}} />
              <g.Column @id="logs" @label="Logs" @value={{logsText}} @minSize={{120}} />
            </DataGrid>
          </section>
          {{#if this.selected}}
            <CodeLineDetail @file={{@model.file}} @line={{this.selected}} @releaseCode={{this.releaseCode}} @hosts={{this.hosts}} />
          {{/if}}
        </div>
      {{else}}
        <p class="bd-muted" data-test-code-empty>No spans, errors or logs from this file in the last {{@model.days}} days. Code origin needs SDK 0.7 or later.</p>
      {{/if}}
    {{else if @model.files.length}}
      <section class="bd-card">
        <DataGrid @label="Files" @rows={{@model.files}} @rowId={{fileId}} @maxRows={{15}} @onRowActivate={{this.openFile}} as |g|>
          <g.Column @id="file" @label="File" @value={{fileOf}} @sortable={{true}} @flex={{4}} @minSize={{240}}>
            <:cell as |c|><a href="#/code?file={{c.data.file}}" class="bd-mono" data-test-code-file={{c.data.file}} {{on "click" (fn this.fileClick c.data.file)}}>{{c.data.file}}</a></:cell>
          </g.Column>
          <g.Column @id="service" @label="Service" @value={{serviceOf}} @sortable={{true}} @minSize={{120}} />
          <g.Column @id="errors" @label="Errors" @value={{errors}} @sortable={{true}} @align="end" @minSize={{80}} />
          <g.Column @id="spans" @label="Spans" @value={{spans}} @sortable={{true}} @align="end" @minSize={{80}} />
          <g.Column @id="logs" @label="Logs" @value={{logCount}} @sortable={{true}} @align="end" @minSize={{80}} />
        </DataGrid>
      </section>
    {{else}}
      <p class="bd-muted" data-test-code-empty>No spans, errors or logs with a code origin in the last {{@model.days}} days. Code origin needs SDK 0.7 or later.</p>
    {{/if}}
  </template>

  /** A click on a file link: the router moves, with no page load. */
  fileClick = (file: string, event: Event) => {
    event.preventDefault()
    void this.router.transitionTo('code', { queryParams: { file, line: '' } })
  }

  lineClick = (line: number, event: Event) => {
    event.preventDefault()
    event.stopPropagation()
    this.args.controller.line = String(line)
  }
}

const CodePage: TOC<{ Args: { model: Model; controller: CodeController } }> = <template><CodeView @model={{@model}} @controller={{@controller}} /></template>

export default CodePage
