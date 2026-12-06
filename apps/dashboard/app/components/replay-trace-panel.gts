import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import { service } from '@ember/service'
import { waitForPromise } from '@ember/test-waiters'
import type { SpanRecord } from '@benchdog-ts/core'

import TraceWaterfall from './trace-waterfall.gts'
import type { ReplayClock } from '../replay-clock.ts'
import type ApiService from '../services/api.ts'
import type ReplayTracesService from '../services/replay-traces.ts'
import type SessionService from '../services/session.ts'

/** The start and the end of a span, in ms since the epoch. */
const startOf = (span: SpanRecord) => Date.parse(span.timestamp)
const endOf = (span: SpanRecord) => startOf(span) + span.durationNs / 1e6

const eq = (a: unknown, b: unknown) => a === b

/** The span at a time: of the spans that cover it, the one that starts last (the deepest). */
export function spanAt(spans: readonly SpanRecord[], at: number): SpanRecord | undefined {
  let found: SpanRecord | undefined
  for (const span of spans)
    if (startOf(span) <= at && at < endOf(span) && (!found || startOf(span) >= startOf(found)))
      found = span
  return found
}

/**
 * The trace beside the replay (FR-18): the waterfall of the trace page for the trace that "Open
 * trace" chose. The span at the playhead has a highlight, and a click on a span seeks the replay
 * to its start. "Open full page" opens the trace page at the selected span.
 */
export default class ReplayTracePanel extends Component<{
  Element: HTMLElement
  Args: { clock: ReplayClock }
}> {
  @service declare api: ApiService
  @service declare session: SessionService
  @service('replay-traces') declare traces: ReplayTracesService
  @tracked private loaded: { traceId: string; spans: SpanRecord[] } | null = null
  private loading = ''

  get opened() {
    return this.traces.opened
  }

  /** The spans of the opened trace. It loads them one time for each trace. */
  get spans(): SpanRecord[] | null {
    const traceId = this.opened?.traceId
    if (!traceId) return null
    if (this.loaded?.traceId === traceId) return this.loaded.spans
    if (this.loading !== traceId) {
      this.loading = traceId
      void waitForPromise(
        this.api
          .trace(this.session.environment, traceId)
          .catch(() => [] as SpanRecord[])
          .then(spans => {
            if (this.opened?.traceId === traceId) this.loaded = { traceId, spans }
          }),
      )
    }
    return null
  }

  /** What the panel shows: no trace yet, the load, a trace that is not kept, or the spans. */
  get state(): 'none' | 'loading' | 'gone' | 'ready' {
    if (!this.opened) return 'none'
    const spans = this.spans
    if (!spans) return 'loading'
    return spans.length ? 'ready' : 'gone'
  }

  get readySpans(): SpanRecord[] {
    return this.spans ?? []
  }

  /** The id of the span at the playhead. */
  get current(): string | undefined {
    const spans = this.spans
    if (!spans) return undefined
    return spanAt(spans, this.args.clock.index.start + this.args.clock.time)?.spanId
  }

  /** Selects a span, and seeks the replay to its start, paused. */
  seek = (spanId: string) => {
    this.traces.select(spanId)
    const span = this.spans?.find(s => s.spanId === spanId)
    if (span) this.args.clock.pauseAt(startOf(span) - this.args.clock.index.start)
  }

  <template>
    <section class="bd-trace-panel" role="region" aria-label="Trace beside the replay" data-test-trace-panel ...attributes>
      <div class="bd-trace-panel-head">
        <h2 class="bd-inspector-title">Trace</h2>
        {{#if this.opened}}
          <span class="bd-mono bd-muted bd-trace-panel-id" data-test-trace-panel-id>{{this.opened.traceId}}</span>
          <LinkTo @route="trace" @model={{this.opened.traceId}} @query={{hash span=this.opened.spanId}} class="bd-trace-panel-full" data-test-open-full-page>Open full page</LinkTo>
        {{/if}}
      </div>
      <div class="bd-trace-panel-body">
        {{#if (eq this.state "ready")}}
          <TraceWaterfall @spans={{this.readySpans}} @selected={{this.opened.spanId}} @current={{this.current}} @onSelect={{this.seek}} />
        {{else if (eq this.state "gone")}}
          <p class="bd-inspector-note" data-test-trace-panel-message>The trace is not kept (sampling or retention).</p>
        {{else if (eq this.state "loading")}}
          <p class="bd-inspector-note" data-test-trace-panel-message>Loading the trace</p>
        {{else}}
          <p class="bd-inspector-note" data-test-trace-panel-message>Choose "Open trace" on a row to see its trace here.</p>
        {{/if}}
      </div>
    </section>
  </template>
}
