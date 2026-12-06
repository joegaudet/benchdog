import Component from '@glimmer/component'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import { htmlSafe } from '@ember/template'
import type { SpanRecord } from '@benchdog-ts/core'

import { commitUrl } from '../code-links.ts'
import { durationText, serviceColor } from '../trace-model.ts'
import type { TraceModel } from '../trace-model.ts'

const time = (epochMs: number) => {
  const iso = new Date(epochMs).toISOString()
  return `${iso.slice(0, 10)} ${iso.slice(11, 23)}`
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const dotStyle = (service: string) => htmlSafe(`--c:${serviceColor(service)}`)

interface Signature {
  Element: HTMLElement
  Args: {
    trace: TraceModel
    traceId: string
    replayId: string
    /** The span that "Watch the replay" opens at. */
    anchor: SpanRecord | undefined
    /** The selected span, for the text after "Watch the replay". */
    selectedName: string
  }
}

/**
 * The header of a trace (FR-1): the request of the trace, its service and status, the total time,
 * the counts, the start, the release with its commit, the trace id, the replay and the person.
 */
export default class TraceHeader extends Component<Signature> {
  get head() {
    return this.args.trace.head?.span
  }

  /** `402 · 4 error spans`, `4 error spans` or `OK`. */
  get status(): string {
    const errors = this.args.trace.errors.length
    const code = this.head?.attributes['http.response.status_code'] ?? ''
    if (!errors) return code ? `${code} · OK` : 'OK'
    return [code, plural(errors, 'error span')].filter(Boolean).join(' · ')
  }

  get release() {
    const resource = this.head?.resource ?? {}
    return {
      name: resource['service.version'] ?? '',
      commit: resource['vcs.ref.head.revision'] ?? '',
      url: commitUrl(resource['vcs.repository.url.full'] ?? '', resource['vcs.ref.head.revision'] ?? ''),
    }
  }

  /** The person of the trace: the `user.id` of its first span that has one. */
  get person(): string {
    return this.args.trace.nodes.find(n => n.span.attributes['user.id'])?.span.attributes['user.id'] ?? ''
  }

  <template>
    <header class="bd-trace-head" ...attributes>
      <div class="bd-trace-title">
        <h1 class="bd-mono">{{@trace.title}}</h1>
        <span class="bd-svc" style={{dotStyle @trace.titleService}} data-test-trace-service><i aria-hidden="true"></i>{{@trace.titleService}}</span>
        <span class="bd-pill" data-tone={{if @trace.errors.length "error" "on"}} data-test-trace-status>{{this.status}}</span>
      </div>
      <ul class="bd-trace-facts">
        <li data-test-trace-fact><b>{{durationText @trace.totalMs}}</b> total</li>
        <li data-test-trace-fact><b>{{@trace.spanCount}}</b> spans</li>
        <li data-test-trace-fact><b>{{@trace.services.length}}</b> services</li>
        <li data-test-trace-fact>{{time @trace.startEpochMs}}</li>
        {{#if this.release.name}}
          <li data-test-trace-fact>Release <b>{{this.release.name}}</b>{{#if this.release.commit}} ({{#if this.release.url}}<a href={{this.release.url}} target="_blank" rel="noopener noreferrer" class="bd-mono" aria-label="{{slice7 this.release.commit}}: the commit on the repository host" data-test-trace-commit>{{slice7 this.release.commit}}</a>{{else}}<span class="bd-mono">{{slice7 this.release.commit}}</span>{{/if}}){{/if}}</li>
        {{/if}}
        <li class="bd-mono" data-test-trace-fact>{{@traceId}}</li>
        {{#if @replayId}}
          <li data-test-trace-fact><LinkTo @route="replay" @model={{@replayId}} @query={{hash at=@anchor.timestamp row=@anchor.spanId t=null tab=null}} data-test-watch-replay>Watch the replay</LinkTo>{{#if @selectedName}} <span class="bd-muted">at the span {{@selectedName}}</span>{{/if}}</li>
        {{/if}}
        {{#if this.person}}
          <li class="bd-mono" data-test-trace-fact>{{this.person}}</li>
        {{/if}}
      </ul>
    </header>
  </template>
}

function slice7(commit: string) {
  return commit.slice(0, 7)
}
