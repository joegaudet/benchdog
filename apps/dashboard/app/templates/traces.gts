import Component from '@glimmer/component'
import { service } from '@ember/service'
import { LinkTo } from '@ember/routing'
import type RouterService from '@ember/routing/router-service'
import { Form } from '@ember-formwright/ember'
import type { AiModelUsage, TraceSummary } from '@benchdog-ts/core'

import AiUsage from '../components/ai-usage.gts'
import { TraceSearch, validateTraceSearch } from '../observe.ts'

const ms = (ns: number) => `${(ns / 1e6).toFixed(1)} ms`
const time = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 19)}`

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
        <table class="bd-table" aria-label="Traces">
          <thead>
            <tr><th scope="col">Trace</th><th scope="col">Service</th><th scope="col">Spans</th><th scope="col">Errors</th><th scope="col">Duration</th><th scope="col">Start</th></tr>
          </thead>
          <tbody>
            {{#each @model.traces as |t|}}
              <tr>
                <td><LinkTo @route="trace" @model={{t.traceId}} class="bd-mono">{{t.rootName}}</LinkTo></td>
                <td>{{t.rootService}}</td>
                <td>{{t.spanCount}}</td>
                <td>{{t.errorCount}}</td>
                <td>{{ms t.durationNs}}</td>
                <td>{{time t.start}}</td>
              </tr>
            {{/each}}
          </tbody>
        </table>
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
