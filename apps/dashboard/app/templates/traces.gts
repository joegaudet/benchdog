import type { TOC } from '@ember/component/template-only'
import Component from '@glimmer/component'
import { service } from '@ember/service'
import { LinkTo } from '@ember/routing'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import type { AiModelUsage, TraceSummary } from '@benchdog-ts/core'

import type { GridRow, LatticeCellSignature } from '@ember-lattice/ember'

import AiUsage from '../components/ai-usage.gts'
import DataGrid from '../components/data-grid.gts'
import type { DataColumn } from '../components/data-grid.gts'
import { TraceSearch, validateTraceSearch } from '../observe.ts'

const ms = (ns: unknown) => `${(Number(ns) / 1e6).toFixed(1)} ms`
const time = (iso: unknown) => `${String(iso).slice(0, 10)} ${String(iso).slice(11, 19)}`
const trace = (row: GridRow) => row.original as TraceSummary

/** The name of the root span: a link to the trace. */
const TraceCell: TOC<LatticeCellSignature> = <template>
  {{#let (trace @row) as |t|}}<LinkTo @route="trace" @model={{t.traceId}} class="bd-mono">{{t.rootName}}</LinkTo>{{/let}}
</template>

const columns: DataColumn<TraceSummary>[] = [
  { id: 'trace', header: 'Trace', value: t => t.rootName, cell: TraceCell, flex: 3, minSize: 176 },
  { id: 'service', header: 'Service', value: t => t.rootService, flex: 2, minSize: 112 },
  { id: 'spans', header: 'Spans', value: t => t.spanCount, align: 'end', minSize: 80 },
  { id: 'errors', header: 'Errors', value: t => t.errorCount, align: 'end', minSize: 80 },
  { id: 'duration', header: 'Duration', value: t => t.durationNs, format: ms, align: 'end', minSize: 104 },
  { id: 'start', header: 'Start', value: t => t.start, format: time, minSize: 200 },
]
const traceId = (t: TraceSummary) => t.traceId

interface Model {
  traces: TraceSummary[]
  models: AiModelUsage[]
  search: { service?: string; name?: string; errors?: boolean; minDurationMs?: string }
}

export default class TracesPage extends Component<{ Args: { model: Model } }> {
  @service declare router: RouterService
  form = new TraceSearch(this.args.model.search)

  search = (m: TraceSearch) => {
    this.router.transitionTo('traces', { queryParams: m.toQuery() })
  }

  <template>
    <div class="bd-page-header">
      <div>
        <h1>Traces</h1>
        <p class="bd-subtitle">The traces of the last 7 days with a span that matches. A click in the browser is the root of one trace, through the backend and its jobs.</p>
      </div>
      <LinkTo @route="logs" class="bd-button-link">Search the logs</LinkTo>
    </div>
    <section class="bd-card bd-card-padded bd-narrow">
      <Form @model={{this.form}} @name="trace-search" @validator={{validateTraceSearch}} @onSubmit={{this.search}} as |f|>
        <f.Field @for="name" @label="Span name" @hint="Text in the name of a span, for example checkout." />
        <f.Field @for="service" @label="Service" @hint="The service.name of the span." />
        <f.Field @for="minDurationMs" @label="Slower than (ms)" />
        <f.Field @for="errors" @control="checkbox" @label="Only spans with an error" />
        <f.Submit>Search</f.Submit>
      </Form>
    </section>
    {{#if @model.traces.length}}
      <section class="bd-card">
        <DataGrid @label="Traces" @rows={{@model.traces}} @columns={{columns}} @rowId={{traceId}} @maxRows={{15}} />
      </section>
    {{else}}
      <p class="bd-muted" data-test-no-traces>No traces match.</p>
    {{/if}}
    {{#if @model.models.length}}
      <h2>AI models</h2>
      <AiUsage @models={{@model.models}} />
    {{/if}}
  </template>
}
