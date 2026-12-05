import type { TOC } from '@ember/component/template-only'
import Component from '@glimmer/component'
import { cached } from '@glimmer/tracking'
import type { LogRecord, SpanRecord } from '@benchdog-ts/core'

import DataGrid from '../components/data-grid.gts'
import LevelColumn from '../components/log-level.gts'
import ServiceLegend from '../components/service-legend.gts'
import SpanPanel from '../components/span-panel.gts'
import TraceHeader from '../components/trace-header.gts'
import TraceWaterfall from '../components/trace-waterfall.gts'
import { TraceModel } from '../trace-model.ts'
import type TraceController from '../controllers/trace.ts'

/** The replay of the trace: the `benchdog.replay.id` of its first span that has one. */
const replayOf = (spans: SpanRecord[]) =>
  spans.find(s => s.attributes['benchdog.replay.id'])?.attributes['benchdog.replay.id'] ?? ''

const time = (iso: unknown) => `${String(iso).slice(0, 10)} ${String(iso).slice(11, 23)}`

const timestamp = (l: LogRecord) => l.timestamp
const service = (l: LogRecord) => l.serviceName
const body = (l: LogRecord) => l.body

/** The trace page (FR-1 to FR-5): the header, the legend, the view and the span panel. */
class TraceView extends Component<{
  Args: { model: { traceId: string; spans: SpanRecord[]; logs: LogRecord[] }; controller: TraceController }
}> {
  @cached
  get trace() {
    return new TraceModel(this.args.model.spans)
  }

  /** The selected span: the `span` param when the trace has it, else none. */
  get selected(): SpanRecord | undefined {
    return this.args.model.spans.find(s => s.spanId === this.args.controller.span)
  }

  /** The span of the panel: the selected span, else the root span. */
  get panelNode() {
    return (this.selected && this.trace.node(this.selected.spanId)) ?? this.trace.root
  }

  /** The span that "Watch the replay" opens at: the selected span, else the root span. */
  get anchor(): SpanRecord | undefined {
    const spans = this.args.model.spans
    return this.selected ?? spans.find(s => !s.parentSpanId) ?? spans[0]
  }

  get replay() {
    return replayOf(this.args.model.spans)
  }

  get selectedName(): string {
    return this.selected?.name ?? ''
  }

  select = (spanId: string) => {
    this.args.controller.span = spanId
  }

  <template>
    <section class="bd-trace-page" aria-label="Trace">
      {{#if @model.spans.length}}
        <TraceHeader @trace={{this.trace}} @traceId={{@model.traceId}} @replayId={{this.replay}} @anchor={{this.anchor}} @selectedName={{this.selectedName}} />
        <div class="bd-trace">
          <div class="bd-trace-main">
            <ServiceLegend @services={{this.trace.services}} />
            <TraceWaterfall @spans={{@model.spans}} @selected={{this.selected.spanId}} @onSelect={{this.select}} @replayLinks={{true}} />
          </div>
          {{#if this.panelNode}}
            <SpanPanel @node={{this.panelNode}} @logs={{@model.logs}} @replayId={{this.replay}} />
          {{/if}}
        </div>
      {{else}}
        <div class="bd-page-header">
          <div>
            <h1>Trace</h1>
            <p class="bd-subtitle bd-mono">{{@model.traceId}}</p>
          </div>
        </div>
        <p class="bd-muted" data-test-no-trace>The trace is not kept (sampling or retention).</p>
      {{/if}}
      <h2>Logs</h2>
      {{#if @model.logs.length}}
        <section class="bd-card">
          <DataGrid @label="Logs" @rows={{@model.logs}} as |g|>
            <g.Column @id="time" @label="Time" @value={{timestamp}} @format={{time}} @sortable={{true}} @minSize={{240}} />
            <LevelColumn @g={{g}} />
            <g.Column @id="service" @label="Service" @value={{service}} @sortable={{true}} @minSize={{112}} />
            <g.Column @id="message" @label="Message" @value={{body}} @sortable={{true}} @flex={{4}} @minSize={{240}} />
          </DataGrid>
        </section>
      {{else}}
        <p class="bd-muted">No logs in this trace.</p>
      {{/if}}
    </section>
  </template>
}

const TracePage: TOC<{
  Args: { model: { traceId: string; spans: SpanRecord[]; logs: LogRecord[] }; controller: TraceController }
}> = <template><TraceView @model={{@model}} @controller={{@controller}} /></template>

export default TracePage
