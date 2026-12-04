import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { fn, hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import { htmlSafe } from '@ember/template'
import { service } from '@ember/service'
import { waitForPromise } from '@ember/test-waiters'
import { Input } from '@ember-joinery/ember'
import type { BenchdogEvent, LogRecord, SpanRecord } from '@benchdog-ts/core'
import type { LatticeCellSignature } from '@ember-lattice/ember'
import type { TOC } from '@ember/component/template-only'

import DataGrid from './data-grid.gts'
import TraceLinkCell from './trace-link-cell.gts'
import type { DataColumn } from './data-grid.gts'
import Segmented from './segmented.gts'
import TraceWaterfall from './trace-waterfall.gts'
import { currentIndex, rowTone } from '../replay-panels.ts'
import type { PanelArgs } from '../replay-panels.ts'
import { clockText } from '../replay-index.ts'
import type { ReplayRow } from '../replay-index.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

type Request = Extract<BenchdogEvent, { kind: 'request' }>

const request = (r: ReplayRow) => r.payload as Request

/** The time that the backend keeps a trace and its logs (BENCHDOG_OBSERVE_PLAN.md). */
const TRACE_DAYS = 14

const failed = (r: ReplayRow) => Boolean(r.level)

/** The name of a request: the path of the page origin, or the host and the path. */
const nameOf = (r: ReplayRow) => r.text.replace(/^\S+ /, '').replace(/ \S+$/, '')

const duration = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`)

const TYPES = [
  { value: 'all', label: 'All' },
  { value: 'xhr', label: 'Fetch/XHR' },
  { value: 'doc', label: 'Doc' },
  { value: 'js', label: 'JS' },
  { value: 'failed', label: 'Failed' },
]

const TYPE_OF: Record<string, (r: ReplayRow) => boolean> = {
  all: () => true,
  xhr: r => ['fetch', 'xhr'].includes(request(r).initiator),
  doc: r => request(r).initiator === 'document',
  js: r => request(r).initiator === 'script',
  failed,
}

/**
 * The filter of the Network tab (FR-8): words in the URL, and `status:`, `method:` and
 * `domain:` fields. Each part must match.
 */
export function networkFilter(text: string): (r: ReplayRow) => boolean {
  const parts = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return r => {
    const req = request(r)
    let host = ''
    try {
      host = new URL(req.url).host
    } catch {
      host = ''
    }
    return parts.every(part => {
      const [field, value] = part.includes(':') ? (part.split(/:(.*)/s) as [string, string]) : ['', part]
      if (field === 'status') return String(req.status) === value
      if (field === 'method') return req.method.toLowerCase() === value
      if (field === 'domain') return host.toLowerCase().includes(value)
      return req.url.toLowerCase().includes(part)
    })
  }
}

/** The waterfall bar of a request: its start and its duration in the replay. */
const Waterfall: TOC<LatticeCellSignature> = <template>
  <span class="bd-wf" aria-hidden="true"><i style={{barStyle @row}}></i></span>
</template>

// shortcut: the bars use the duration of the replay that the Network tab shows now. The page
// shows one replay at a time. Upgrade to a column option when a page shows two replays.
let totalMs = 1
const barStyle = (gridRow: { original: unknown }) => {
  const r = gridRow.original as ReplayRow
  return htmlSafe(
    `left:${Math.min(100, (r.time / totalMs) * 100).toFixed(2)}%;width:${Math.max(1, (request(r).duration / totalMs) * 100).toFixed(2)}%`,
  )
}

const columns: DataColumn<ReplayRow>[] = [
  { id: 'time', header: 'Time', value: r => r.time, format: v => clockText(Number(v)), mono: true, minSize: 96, sort: false },
  { id: 'name', header: 'Name', value: nameOf, mono: true, flex: 3, minSize: 120, sort: false },
  { id: 'status', header: 'Status', value: r => request(r).status || 'failed', minSize: 60, sort: false },
  { id: 'type', header: 'Type', value: r => request(r).initiator, minSize: 64, sort: false },
  { id: 'duration', header: 'Duration', value: r => duration(request(r).duration), align: 'end', minSize: 76, sort: false },
  { id: 'waterfall', header: 'Waterfall', value: () => '', cell: Waterfall, minSize: 80, sort: false },
  { id: 'trace', header: 'Trace', value: r => r.traceId ?? '', cell: TraceLinkCell, minSize: 104, sort: false },
]

const rowId = (r: ReplayRow) => r.id

const DETAIL_TABS = ['Headers', 'Payload', 'Response', 'Timing', 'Trace'] as const
type DetailTab = (typeof DETAIL_TABS)[number]

const eq = (a: unknown, b: unknown) => a === b
const entries = (h: Record<string, string> | undefined) =>
  Object.entries(h ?? {}).map(([name, value]) => ({ name, value }))

/**
 * The Network tab (FR-8): each request as a grid row, with type chips and a filter with fields.
 * A failed request (status 0, or 400 and more) is red. The selected request shows the detail tabs
 * Headers, Payload, Response, Timing and Trace. Trace shows the backend spans of the request,
 * its logs and its flag checks.
 */
export default class ReplayNetwork extends Component<{ Args: PanelArgs }> {
  @service declare api: ApiService
  @service declare session: SessionService
  @tracked query = ''
  @tracked type = 'all'
  @tracked detail: DetailTab = 'Headers'
  @tracked trace: { spans: SpanRecord[]; logs: LogRecord[]; for: string } | null = null

  get all() {
    totalMs = Math.max(1, this.args.clock.duration)
    return this.args.clock.index.network
  }

  get rows(): ReplayRow[] {
    const keep = TYPE_OF[this.type] ?? TYPE_OF.all!
    const match = networkFilter(this.query)
    return this.all.filter(r => keep(r) && match(r))
  }

  get tone() {
    const base = rowTone(this.rows, this.args.clock.time, this.args.selected)
    return (r: ReplayRow) => {
      const tone = base(r)
      return failed(r) && tone !== 'selected' ? `${tone} failed` : tone
    }
  }

  get follow() {
    return this.args.follow ? currentIndex(this.rows, this.args.clock.time) : null
  }

  get chosen() {
    return this.all.find(r => r.id === this.args.selected)
  }

  get req() {
    return this.chosen ? request(this.chosen) : null
  }

  get startText() {
    return clockText(this.chosen?.time ?? 0)
  }

  get recorded() {
    return this.req?.detail === 'recorded'
  }

  get tooOld() {
    return this.req ? Date.now() - this.req.start > TRACE_DAYS * 86_400_000 : false
  }

  get flags() {
    const out: string[] = []
    for (const span of this.trace?.spans ?? []) {
      for (const [key, value] of Object.entries(span.attributes)) {
        if (key.startsWith('feature_flag.')) out.push(`${key.slice(13)} = ${value}`)
      }
    }
    return [...new Set(out)]
  }

  search = (event: Event) => (this.query = (event.target as HTMLInputElement).value)
  setType = (type: string) => (this.type = type)
  activate = (id: string) => {
    const row = this.rows.find(r => r.id === id)
    if (!row) return
    this.args.onSelect(row)
    if (this.detail === 'Trace') requestAnimationFrame(() => this.loadTrace())
  }

  openDetail = (tab: DetailTab) => {
    this.detail = tab
    if (tab === 'Trace') this.loadTrace()
  }

  /** Loads the spans and the logs of the trace of the request, one time for each request. */
  loadTrace() {
    const req = this.req
    const id = req?.traceId
    if (!req || !id || this.tooOld || this.trace?.for === id) return
    const env = this.session.environment
    void waitForPromise(
      Promise.all([
        this.api.trace(env, id),
        this.api.traceLogs(env, id, new Date(req.start).toISOString()).catch(() => []),
      ]).then(([spans, logs]) => {
        this.trace = { spans, logs, for: id }
      }),
    )
  }

  <template>
    {{#if this.all.length}}
      <div class="bd-inspector-tools">
        <Input type="search" placeholder="Filter: text, status:402, method:post, domain:" aria-label="Filter requests" value={{this.query}} {{on "input" this.search}} />
        <Segmented aria-label="Types" @value={{this.type}} @options={{TYPES}} @onChange={{this.setType}} />
      </div>
      {{#if this.rows.length}}
        <DataGrid
          @label="Network"
          class="bd-network-grid"
          @rows={{this.rows}}
          @columns={{columns}}
          @rowId={{rowId}}
          @maxRows={{10}}
          @fill={{true}}
          @rowTone={{this.tone}}
          @followIndex={{this.follow}}
          @onRowActivate={{this.activate}}
          @onUserScroll={{@onUserScroll}}
        />
      {{else}}
        <p class="bd-inspector-note" data-test-empty>No request matches.</p>
      {{/if}}
      {{#if this.req}}
        <section class="bd-inspector-detail" aria-label="Request details" data-test-request-detail>
          <h2 class="bd-inspector-title"><span class="bd-mono">{{this.req.method}} {{this.req.url}}</span> <span class="bd-signal" data-tone={{if this.chosen.level "error"}}>{{if this.req.status this.req.status "failed"}}</span></h2>
          <div class="bd-subtabs" role="tablist" aria-label="Request details">
            {{#each DETAIL_TABS as |t|}}
              <button type="button" role="tab" aria-selected={{if (eq t this.detail) "true" "false"}} data-test-detail-tab={{t}} {{on "click" (fn this.openDetail t)}}>{{t}}</button>
            {{/each}}
          </div>
          <div role="tabpanel" aria-label={{this.detail}} data-test-detail>
            {{#if (eq this.detail "Headers")}}
              {{#if this.recorded}}
                <h3 class="bd-inspector-head">Request headers</h3>
                <dl class="bd-kv">{{#each (entries this.req.requestHeaders) as |h|}}<dt>{{h.name}}</dt><dd class="bd-mono">{{h.value}}</dd>{{/each}}</dl>
                <h3 class="bd-inspector-head">Response headers</h3>
                <dl class="bd-kv">{{#each (entries this.req.responseHeaders) as |h|}}<dt>{{h.name}}</dt><dd class="bd-mono">{{h.value}}</dd>{{/each}}</dl>
              {{else}}
                <p class="bd-inspector-note">Not recorded: the URL is not on the network allow list.</p>
              {{/if}}
            {{else if (eq this.detail "Payload")}}
              {{#if this.req.requestBody}}
                <pre class="bd-stack">{{this.req.requestBody}}</pre>
              {{else if this.recorded}}
                <p class="bd-inspector-note">No body, or bodies are off in the capture rules.</p>
              {{else}}
                <p class="bd-inspector-note">Not recorded: the URL is not on the network allow list</p>
              {{/if}}
            {{else if (eq this.detail "Response")}}
              {{#if this.req.responseBody}}
                <pre class="bd-stack">{{this.req.responseBody}}</pre>
              {{else if this.recorded}}
                <p class="bd-inspector-note">No body, or bodies are off in the capture rules.</p>
              {{else}}
                <p class="bd-inspector-note">Not recorded: the URL is not on the network allow list</p>
              {{/if}}
            {{else if (eq this.detail "Timing")}}
              <dl class="bd-kv">
                <dt>Start</dt><dd class="bd-mono">{{this.startText}}</dd>
                <dt>Duration</dt><dd class="bd-mono">{{duration this.req.duration}}</dd>
                <dt>Request size</dt><dd class="bd-mono">{{this.req.requestSize}} B</dd>
                <dt>Response size</dt><dd class="bd-mono">{{this.req.responseSize}} B</dd>
                <dt>Initiator</dt><dd class="bd-mono">{{this.req.initiator}}</dd>
              </dl>
            {{else}}
              {{#if this.tooOld}}
                <p class="bd-inspector-note" data-test-trace-note>The trace is older than the trace retention (14 days)</p>
              {{else if this.req.traceId}}
                {{#if this.trace.spans.length}}
                  <p class="bd-inspector-note">Trace <span class="bd-mono">{{this.req.traceId}}</span> · <LinkTo @route="trace" @model={{this.req.traceId}} @query={{hash span=this.req.spanId}} data-test-open-the-trace>Open the trace</LinkTo></p>
                  <TraceWaterfall @spans={{this.trace.spans}} aria-label="Trace of the request" />
                  {{#each this.trace.logs as |l|}}
                    <p class="bd-inspector-note" data-test-trace-log>Log: <span class="bd-mono">{{l.severityText}} {{l.body}}</span></p>
                  {{/each}}
                  {{#each this.flags as |f|}}
                    <p class="bd-inspector-note" data-test-trace-flag>Flag <span class="bd-mono">{{f}}</span></p>
                  {{/each}}
                {{else if this.trace}}
                  <p class="bd-inspector-note" data-test-trace-note>The trace is not kept (sampling or retention)</p>
                {{else}}
                  <p class="bd-inspector-note">Loading the trace…</p>
                {{/if}}
              {{else}}
                <p class="bd-inspector-note" data-test-trace-note>This request has no trace: it comes from Resource Timing.</p>
              {{/if}}
            {{/if}}
          </div>
        </section>
      {{/if}}
    {{else}}
      <p class="bd-inspector-note" data-test-empty>This replay was recorded by an SDK before 0.6. It has no console or network data.</p>
    {{/if}}
  </template>
}
