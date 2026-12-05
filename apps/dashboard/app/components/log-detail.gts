import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import { service } from '@ember/service'
import { waitForPromise } from '@ember/test-waiters'
import { modifier } from 'ember-modifier'
import { codeOrigin } from '@benchdog-ts/core'
import type { CodeHostKind, LogRecord } from '@benchdog-ts/core'

import CodeLink from './code-link.gts'
import type { ReleaseCode } from '../code-links.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

/** The text of a record: its body, or the exception of an error record. */
export const logMessage = (l: LogRecord) =>
  l.body ||
  [l.attributes['exception.type'], l.attributes['exception.message']].filter(Boolean).join(': ') ||
  [l.attributes['benchdog.kind'], l.attributes['url.path']].filter(Boolean).join(' ')

interface Signature {
  Element: HTMLElement
  Args: {
    record: LogRecord
    releaseCode: ReleaseCode | null
    hosts?: Record<string, CodeHostKind>
  }
}

/**
 * The detail of a log record (FR-17): the body, the level, the service, the release, "Written by"
 * with the code origin, the span and the trace, "Watch the replay at this log", and all attributes.
 */
export default class LogDetail extends Component<Signature> {
  @service declare api: ApiService
  @service declare session: SessionService
  /** The name of the span of the record, when its trace is kept. */
  @tracked spanName = ''

  get origin() {
    return codeOrigin(this.args.record.attributes)
  }

  get release() {
    return this.args.record.resource['service.version'] ?? ''
  }

  get replayId() {
    return this.args.record.attributes['benchdog.replay.id'] ?? ''
  }

  get attributes() {
    return Object.entries(this.args.record.attributes)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => ({ key, value }))
  }

  /** Loads the name of the span of the record from its trace. */
  loadSpan = modifier((_element: HTMLElement, [record]: [LogRecord]) => {
    this.spanName = ''
    if (!record.traceId || !record.spanId) return
    void waitForPromise(
      this.api
        .trace(this.session.environment, record.traceId)
        .then(spans => {
          if (this.args.record === record) this.spanName = spans.find(s => s.spanId === record.spanId)?.name ?? ''
        })
        .catch(() => undefined),
    )
  })

  <template>
    <aside class="bd-card bd-card-padded bd-log-detail" aria-label="Log record" {{this.loadSpan @record}} ...attributes>
      <h2 class="bd-mono" data-test-log-title>{{logMessage @record}}</h2>
      <ul class="bd-trace-facts">
        <li data-test-log-fact><span class="bd-level" data-level={{@record.severityText}}>{{@record.severityText}}</span></li>
        <li data-test-log-fact>{{@record.serviceName}}</li>
        {{#if this.release}}<li data-test-log-fact>Release {{this.release}}</li>{{/if}}
        <li class="bd-mono" data-test-log-fact>{{@record.timestamp}}</li>
      </ul>
      {{#if this.origin}}
        <p class="bd-written-by" data-test-written-by>Written by <span class="bd-mono">{{if this.origin.function this.origin.function "?"}}</span> <CodeLink @file={{this.origin.file}} @line={{this.origin.line}} @release={{@releaseCode}} @releaseName={{this.release}} @hosts={{@hosts}} /></p>
      {{/if}}
      <p class="bd-span-links">
        {{#if @record.spanId}}
          <LinkTo @route="trace" @model={{@record.traceId}} @query={{hash span=@record.spanId view=null from=null to=null}} data-test-log-span>Span {{if this.spanName this.spanName @record.spanId}}</LinkTo>
        {{/if}}
        {{#if @record.traceId}}
          <LinkTo @route="trace" @model={{@record.traceId}} @query={{hash span=null view=null from=null to=null}} data-test-log-trace>Trace {{@record.traceId}}</LinkTo>
        {{/if}}
        {{#if this.replayId}}
          <LinkTo @route="replay" @model={{this.replayId}} @query={{hash at=@record.timestamp tab="console" t=null row=null}} data-test-log-replay>Watch the replay at this log</LinkTo>
        {{/if}}
      </p>
      <h3>Attributes</h3>
      <dl class="bd-kv">
        {{#each this.attributes as |a|}}
          <div data-test-log-attribute={{a.key}}><dt>{{a.key}}</dt> <dd>{{a.value}}</dd></div>
        {{/each}}
      </dl>
    </aside>
  </template>
}
