import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'
import type { LogRecord, SpanRecord } from '@benchdog-ts/core'

import TraceWaterfall from '../components/trace-waterfall.gts'

/** The replay of the trace: the `benchdog.replay.id` of its first span that has one. */
const replayOf = (spans: SpanRecord[]) =>
  spans.find(s => s.attributes['benchdog.replay.id'])?.attributes['benchdog.replay.id'] ?? ''

const time = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 23)}`

const TracePage: TOC<{ Args: { model: { traceId: string; spans: SpanRecord[]; logs: LogRecord[] } } }> = <template>
  <div class="bd-page-header">
    <div>
      <h1>Trace</h1>
      <p class="bd-subtitle bd-mono">{{@model.traceId}}</p>
    </div>
  </div>
  {{#let (replayOf @model.spans) as |replay|}}
    {{#if replay}}
      <p><LinkTo @route="replay" @model={{replay}}>Watch the replay</LinkTo></p>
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
      <table class="bd-table" aria-label="Logs">
        <thead><tr><th scope="col">Time</th><th scope="col">Level</th><th scope="col">Service</th><th scope="col">Message</th></tr></thead>
        <tbody>
          {{#each @model.logs as |l|}}
            <tr>
              <td>{{time l.timestamp}}</td>
              <td>{{l.severityText}}</td>
              <td>{{l.serviceName}}</td>
              <td>{{l.body}}</td>
            </tr>
          {{/each}}
        </tbody>
      </table>
    </section>
  {{else}}
    <p class="bd-muted">No logs in this trace.</p>
  {{/if}}
</template>

export default TracePage
