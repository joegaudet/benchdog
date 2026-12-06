import type { TOC } from '@ember/component/template-only'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import type { LogRecord, SpanRecord } from '@benchdog-ts/core'

import DataGrid from '../components/data-grid.gts'
import type { DataColumn } from '../components/data-grid.gts'
import { levelColumn } from '../components/log-level.gts'
import TraceWaterfall from '../components/trace-waterfall.gts'

/** The replay of the trace: the `benchdog.replay.id` of its first span that has one. */
const replayOf = (spans: SpanRecord[]) =>
  spans.find(s => s.attributes['benchdog.replay.id'])?.attributes['benchdog.replay.id'] ?? ''

/** The start of the first span: "Watch the replay" opens 5 s before it (FR-5). */
const startOf = (spans: SpanRecord[]) => spans[0]?.timestamp ?? ''

const time = (iso: unknown) => `${String(iso).slice(0, 10)} ${String(iso).slice(11, 23)}`

const logColumns: DataColumn<LogRecord>[] = [
  { id: 'time', header: 'Time', value: l => l.timestamp, format: time, minSize: 240 },
  levelColumn,
  { id: 'service', header: 'Service', value: l => l.serviceName, minSize: 112 },
  { id: 'message', header: 'Message', value: l => l.body, flex: 4, minSize: 240 },
]

const TracePage: TOC<{ Args: { model: { traceId: string; spans: SpanRecord[]; logs: LogRecord[] } } }> = <template>
  <div class="bd-page-header">
    <div>
      <h1>Trace</h1>
      <p class="bd-subtitle bd-mono">{{@model.traceId}}</p>
    </div>
  </div>
  {{#let (replayOf @model.spans) as |replay|}}
    {{#if replay}}
      <p><LinkTo @route="replay" @model={{replay}} @query={{hash at=(startOf @model.spans) t=null tab=null row=null}}>Watch the replay</LinkTo></p>
    {{/if}}
  {{/let}}
  {{#if @model.spans.length}}
    <TraceWaterfall @spans={{@model.spans}} />
  {{else}}
    <p class="bd-muted" data-test-no-trace>The trace is not kept (sampling or retention).</p>
  {{/if}}
  <h2>Logs</h2>
  {{#if @model.logs.length}}
    <section class="bd-card">
      <DataGrid @label="Logs" @rows={{@model.logs}} @columns={{logColumns}} />
    </section>
  {{else}}
    <p class="bd-muted">No logs in this trace.</p>
  {{/if}}
</template>

export default TracePage
