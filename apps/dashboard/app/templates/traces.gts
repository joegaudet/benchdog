import Component from '@glimmer/component'
import { service } from '@ember/service'
import { fn, hash } from '@ember/helper'
import { on } from '@ember/modifier'
import { LinkTo } from '@ember/routing'
import { htmlSafe } from '@ember/template'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import type { AiModelUsage, TraceFacets, TraceSummary } from '@benchdog-ts/core'

import AiUsage from '../components/ai-usage.gts'
import DataGrid from '../components/data-grid.gts'
import ListInspector from '../components/list-inspector.gts'
import Segmented from '../components/segmented.gts'
import TraceHistogram from '../components/trace-histogram.gts'
import type TracesController from '../controllers/traces.ts'
import { TraceSearch, durationToken, parseTraceSearch, validateTraceSearch, withTraceField } from '../observe.ts'
import { serviceColor } from '../trace-model.ts'

const ms = (ns: unknown) => `${(Number(ns) / 1e6).toFixed(1)} ms`
const time = (iso: unknown) => `${String(iso).slice(0, 10)} ${String(iso).slice(11, 19)}`
const rootName = (t: TraceSummary) => t.rootName
const rootService = (t: TraceSummary) => t.rootService
const spans = (t: TraceSummary) => t.spanCount
const serviceCount = (t: TraceSummary) => t.serviceCount
const duration = (t: TraceSummary) => t.durationNs
const start = (t: TraceSummary) => t.start
const traceId = (t: TraceSummary) => t.traceId
const traceIds = (traces: TraceSummary[]) => traces.map(t => t.traceId)
const find = (traces: TraceSummary[], id: string) => traces.find(t => t.traceId === id)
/** `selected` for the row of the trace in the inspector. */
const toneOf = (selected: string) => (t: TraceSummary) => (selected && t.traceId === selected ? 'selected' : undefined)
const dot = (service: string) => htmlSafe(`background: ${serviceColor(service)}`)

const RANGES = [
  { value: '1h', label: '1 h' },
  { value: '24h', label: '24 h' },
  { value: '7d', label: '7 d' },
]

/** The time of each service of a trace, the most first, with its percent of the sum. */
function timeBar(t: TraceSummary) {
  const entries = Object.entries(t.services ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const sum = entries.reduce((s, [, v]) => s + v, 0) || 1
  const parts = entries.map(([service, v]) => ({
    service,
    pct: Math.round((v / sum) * 100),
    style: htmlSafe(`width: ${(v / sum) * 100}%; background: ${serviceColor(service)}`),
  }))
  return {
    parts,
    label: `Time by service: ${parts.map(p => `${p.service} ${p.pct}%`).join(', ')}`,
  }
}

interface Facet {
  group: string
  key: string
  value: string
  count: number
  checked: boolean
  /** No checkbox: the search cannot select it. */
  fixed?: boolean
}

interface Model {
  traces: TraceSummary[]
  facets: TraceFacets
  models: AiModelUsage[]
  q: string
}

const byCount = (a: [string, number], b: [string, number]) => b[1] - a[1] || a[0].localeCompare(b[0])

/**
 * The traces list (FR-10): one search field, range buttons, facets with counts, a duration
 * histogram with p50, p95 and p99, and a grid with the service count and the time by service.
 */
export default class TracesPage extends Component<{ Args: { model: Model; controller: TracesController } }> {
  @service declare router: RouterService
  form = new TraceSearch(this.args.model.q)

  get query() {
    return parseTraceSearch(this.args.model.q).query
  }

  get traceCount() {
    const { ok, error } = this.args.model.facets.status
    return ok + error
  }

  get facetGroups(): { name: string; facets: Facet[] }[] {
    const f = this.args.model.facets
    const q = this.query
    const services = Object.entries(f.services)
      .filter(([, n]) => n > 0)
      .sort(byCount)
      .map(([value, count]) => ({ group: 'Service', key: 'service', value, count, checked: q.service === value }))
    const status: Facet[] = [
      { group: 'Status', key: 'status', value: 'Error', count: f.status.error, checked: q.errors === true },
      { group: 'Status', key: 'status', value: 'Ok', count: f.status.ok, checked: false, fixed: true },
    ].filter(s => s.count > 0)
    const releases = Object.entries(f.releases)
      .filter(([, n]) => n > 0)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ group: 'Release', key: 'release', value, count, checked: q.release === value }))
    return [
      { name: 'Service', facets: services },
      { name: 'Status', facets: status },
      { name: 'Release', facets: releases },
    ].filter(g => g.facets.length)
  }

  #go(q: string) {
    this.form.q = q
    // A new search can leave out the selected trace, so it closes the inspector.
    this.router.transitionTo('traces', { queryParams: { q, sel: '' } })
  }

  search = (m: TraceSearch) => {
    this.#go(m.q.trim())
  }

  toggle = (facet: Facet) => {
    const value = facet.key === 'status' ? 'error' : facet.value
    this.#go(withTraceField(this.args.model.q, facet.key, facet.checked ? null : value))
  }

  pickDuration = (minMs: number, maxMs: number) => {
    this.#go(withTraceField(this.args.model.q, 'duration', `${durationToken(minMs)}..${durationToken(maxMs)}`))
  }

  setRange = (range: string) => {
    this.args.controller.range = range
  }

  <template>
    <ListInspector
      @label="Trace"
      @selected={{@controller.sel}}
      @ids={{traceIds @model.traces}}
      @onSelect={{@controller.select}}
      @onClose={{@controller.close}}
      @onOpen={{@controller.open}}
    >
      <:list>
        <div class="bd-page-header">
          <div>
            <h1>Traces</h1>
            <p class="bd-subtitle">The traces that the sampler kept. A trace goes across services: its root service is where it started.</p>
          </div>
          <LinkTo @route="logs" class="bd-button-link">Search the logs</LinkTo>
        </div>
        <section class="bd-card bd-card-padded bd-traces-search">
          <Form @model={{this.form}} @name="trace-search" @validator={{validateTraceSearch}} @onSubmit={{this.search}} as |f|>
            <f.Field @for="q" @label="Search" @placeholder="service:shop-api status:error duration:>500ms" @hint="The fields service:, status:error, duration:, release: and name:, and text in a span name." />
            <f.Submit>Search</f.Submit>
          </Form>
          <Segmented aria-label="Range" data-test-trace-range @value={{@controller.range}} @options={{RANGES}} @onChange={{this.setRange}} />
        </section>
        <div class="bd-traces-layout">
          <aside class="bd-card bd-card-padded bd-facets" aria-label="Facets">
            {{#each this.facetGroups as |g|}}
              <fieldset class="bd-facet-group">
                <legend>{{g.name}}</legend>
                {{#each g.facets as |facet|}}
                  {{#if facet.fixed}}
                    <div class="bd-facet" data-test-facet data-group={{facet.group}} data-value={{facet.value}}><span>{{facet.value}}</span> <span class="bd-facet-count">{{facet.count}}</span></div>
                  {{else}}
                    <label class="bd-facet" data-test-facet data-group={{facet.group}} data-value={{facet.value}}><input type="checkbox" checked={{facet.checked}} {{on "change" (fn this.toggle facet)}} /> <span>{{facet.value}}</span> <span class="bd-facet-count">{{facet.count}}</span></label>
                  {{/if}}
                {{/each}}
              </fieldset>
            {{else}}
              <p class="bd-muted">No facets.</p>
            {{/each}}
          </aside>
          <div class="bd-traces-main">
            <section class="bd-card bd-card-padded">
              <TraceHistogram @durations={{@model.facets.durationsMs}} @count={{this.traceCount}} @p50={{@model.facets.p50Ms}} @p95={{@model.facets.p95Ms}} @p99={{@model.facets.p99Ms}} @onSelect={{this.pickDuration}} />
            </section>
            {{#if @model.traces.length}}
              <section class="bd-card">
                <DataGrid @label="Traces" @rows={{@model.traces}} @rowId={{traceId}} @maxRows={{15}} @onRowActivate={{@controller.select}} @rowTone={{toneOf @controller.sel}} as |g|>
                  <g.Column @id="start" @label="Start" @value={{start}} @format={{time}} @sortable={{true}} @minSize={{184}} />
                  {{! The name of the root span: a link that selects the trace (FR-1 of the console PRD). }}
                  <g.Column @id="trace" @label="Root span" @value={{rootName}} @sortable={{true}} @flex={{3}} @minSize={{150}}>
                    <:cell as |c|><span class="bd-root-span"><LinkTo @route="traces" @query={{hash sel=c.data.traceId}} class="bd-mono" data-test-root-name>{{c.data.rootName}}</LinkTo>{{#if c.data.errorCount}} <span class="bd-pill bd-pill-small" data-tone="error">error</span>{{/if}}</span></:cell>
                  </g.Column>
                  <g.Column @id="service" @label="Root service" @value={{rootService}} @sortable={{true}} @flex={{2}} @minSize={{112}}>
                    <:cell as |c|><span class="bd-svc-dot" style={{dot c.data.rootService}}></span> {{c.data.rootService}}</:cell>
                  </g.Column>
                  <g.Column @id="duration" @label="Duration" @value={{duration}} @format={{ms}} @sortable={{true}} @align="end" @minSize={{96}} />
                  <g.Column @id="spans" @label="Spans" @value={{spans}} @sortable={{true}} @align="end" @minSize={{76}} />
                  <g.Column @id="services" @label="Services" @value={{serviceCount}} @sortable={{true}} @align="end" @minSize={{84}} />
                  <g.Column @id="time" @label="Time by service" @value={{serviceCount}} @flex={{2}} @minSize={{96}}>
                    <:cell as |c|>
                      {{#let (timeBar c.data) as |bar|}}
                        <span class="bd-time-bar" role="img" aria-label={{bar.label}} data-test-time-bar>{{#each bar.parts as |p|}}<span style={{p.style}}></span>{{/each}}</span>
                      {{/let}}
                    </:cell>
                  </g.Column>
                </DataGrid>
              </section>
            {{else}}
              <p class="bd-muted" data-test-no-traces>No traces match.</p>
            {{/if}}
          </div>
        </div>
        {{#if @model.models.length}}
          <h2>AI models</h2>
          <AiUsage @models={{@model.models}} />
        {{/if}}
      </:list>
      <:pane as |pane|>
        {{#let (find @model.traces @controller.sel) as |trace|}}
          {{#if trace}}
            <pane.Header>
              <pane.Title><span class="bd-mono">{{trace.rootName}}</span></pane.Title>
            </pane.Header>
            <pane.Body class="bd-inspector-body">
              <dl class="bd-kv" data-test-trace-summary>
                <dt>Start</dt><dd class="bd-mono">{{time trace.start}}</dd>
                <dt>Root service</dt><dd data-test-trace-root-service>{{trace.rootService}}</dd>
                <dt>Duration</dt><dd data-test-trace-duration>{{ms trace.durationNs}}</dd>
                <dt>Spans</dt><dd>{{trace.spanCount}}</dd>
                <dt>Errors</dt><dd data-test-trace-errors>{{trace.errorCount}}</dd>
              </dl>
              {{#let (timeBar trace) as |bar|}}
                <h3>Time by service</h3>
                <span class="bd-time-bar" role="img" aria-label={{bar.label}}>{{#each bar.parts as |p|}}<span style={{p.style}}></span>{{/each}}</span>
                <ul class="bd-trace-services" data-test-trace-services>
                  {{#each bar.parts as |p|}}
                    <li><span class="bd-svc-dot" style={{dot p.service}}></span> {{p.service}} {{p.pct}}%</li>
                  {{/each}}
                </ul>
              {{/let}}
              <LinkTo @route="trace" @model={{trace.traceId}} class="bd-button-link">Open the trace page</LinkTo>
            </pane.Body>
          {{else}}
            <pane.Header><pane.Title>Trace</pane.Title></pane.Header>
            <pane.Body><p class="bd-muted" data-test-no-selection>This trace is not in the list.</p></pane.Body>
          {{/if}}
        {{/let}}
      </:pane>
    </ListInspector>
  </template>
}
