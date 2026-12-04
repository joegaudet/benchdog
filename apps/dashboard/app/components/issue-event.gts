import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'

import type { LogRecord } from '@benchdog-ts/core'

import type { IssueEventDetail } from '../services/api.ts'

const ms = (ns: number) => `${(ns / 1e6).toFixed(1)} ms`
const time = (iso: string) => iso.slice(11, 23)
/** The body of a log, or the exception of an error record, which has no body. */
const logText = (l: LogRecord) =>
  l.body ||
  [l.attributes['exception.type'], l.attributes['exception.message']].filter(Boolean).join(': ')

/**
 * One error event of an issue: where and when, the stack trace (with the source maps applied),
 * the breadcrumbs before it, and the spans and the logs of its trace.
 */
const IssueEventView: TOC<{ Element: HTMLElement; Args: { event: IssueEventDetail } }> = <template>
  <article class="bd-card bd-card-padded bd-issue-event" aria-label="Error event" ...attributes>
    <p class="bd-muted" data-test-event-meta>
      {{@event.timestamp}}
      {{#if @event.release}}· release <span class="bd-mono">{{@event.release}}</span>{{/if}}
      {{#if @event.serviceName}}· {{@event.serviceName}}{{/if}}
      {{#if @event.path}}· <span class="bd-mono">{{@event.path}}</span>{{/if}}
    </p>
    {{#if @event.replayId}}
      <p><LinkTo @route="replay" @model={{@event.replayId}}>Watch the replay</LinkTo></p>
    {{/if}}
    <h3>Stack trace</h3>
    <pre class="bd-stack" aria-label="Stack trace">{{@event.stack}}</pre>
    <h3>Breadcrumbs</h3>
    {{#if @event.breadcrumbs.length}}
      <ol aria-label="Breadcrumbs">
        {{#each @event.breadcrumbs as |b|}}<li class="bd-mono">{{b}}</li>{{/each}}
      </ol>
    {{else}}
      <p class="bd-muted">No breadcrumbs.</p>
    {{/if}}
    <h3>Trace <span class="bd-mono">{{@event.traceId}}</span></h3>
    {{#if @event.spans.length}}
      <table class="bd-table" aria-label="Trace">
        <thead><tr><th scope="col">Span</th><th scope="col">Service</th><th scope="col">Duration</th><th scope="col">Status</th></tr></thead>
        <tbody>
          {{#each @event.spans as |s|}}
            <tr>
              <td class="bd-mono">{{s.name}}</td>
              <td>{{s.serviceName}}</td>
              <td>{{ms s.durationNs}}</td>
              <td>{{s.statusCode}}</td>
            </tr>
          {{/each}}
        </tbody>
      </table>
    {{else}}
      <p class="bd-muted" data-test-no-trace>The trace is not kept (sampling or retention).</p>
    {{/if}}
    <h3>Logs</h3>
    {{#if @event.logs.length}}
      <table class="bd-table" aria-label="Logs">
        <thead><tr><th scope="col">Time</th><th scope="col">Level</th><th scope="col">Message</th></tr></thead>
        <tbody>
          {{#each @event.logs as |l|}}
            <tr>
              <td>{{time l.timestamp}}</td>
              <td>{{l.severityText}}</td>
              <td>{{logText l}}</td>
            </tr>
          {{/each}}
        </tbody>
      </table>
    {{else}}
      <p class="bd-muted">No logs in this trace.</p>
    {{/if}}
  </article>
</template>

export default IssueEventView
