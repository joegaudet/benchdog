import Component from '@glimmer/component'
import { fn, hash } from '@ember/helper'
import { on } from '@ember/modifier'
import { LinkTo } from '@ember/routing'
import { htmlSafe } from '@ember/template'
import { modifier } from 'ember-modifier'
import type { SpanRecord } from '@benchdog-ts/core'

/** One row of the waterfall: a span, its depth, and its bar as percentages of the trace. */
interface Row {
  span: SpanRecord
  depth: number
  bar: ReturnType<typeof htmlSafe>
  indent: ReturnType<typeof htmlSafe>
  duration: string
  ai: string
}

const ms = (ns: number) => `${(ns / 1e6).toFixed(1)} ms`

/** The start of a span in nanoseconds from its ISO time (which has nanoseconds). */
const nanos = (s: SpanRecord) =>
  Date.parse(s.timestamp) * 1e6 + Number(s.timestamp.slice(23, 29).padEnd(6, '0') || 0)

/** The model, the tokens and the cost of an AI span (OTel GenAI conventions), or `''`. */
export function aiSummary(a: Record<string, string>): string {
  const model = a['gen_ai.response.model'] || a['gen_ai.request.model']
  if (!model) return ''
  const input = a['gen_ai.usage.input_tokens']
  const output = a['gen_ai.usage.output_tokens']
  const tokens = input || output ? ` · ${input ?? 0} in / ${output ?? 0} out` : ''
  const cost = a['benchdog.gen_ai.cost_usd']
    ? ` · $${Number(a['benchdog.gen_ai.cost_usd']).toFixed(6)}`
    : ''
  return `${model}${tokens}${cost}`
}

const isSelected = (span: SpanRecord, selected: string | undefined) =>
  Boolean(selected) && span.spanId === selected

/** The replay of a span (`benchdog.replay.id`), or `''`. */
const replayOf = (span: SpanRecord) => span.attributes['benchdog.replay.id'] ?? ''

/**
 * The spans of a trace as a waterfall: each child under its parent, in start order, with a bar
 * for its time in the trace. AI spans show the model, the tokens and the cost.
 */
export default class TraceWaterfall extends Component<{
  Element: HTMLElement
  Args: {
    spans: SpanRecord[]
    /** The id of the selected span: it has an outline, and it scrolls into view (FR-16). */
    selected?: string
    /** Called with the id of a span that the user picks. */
    onSelect?: (spanId: string) => void
    /** Each browser span of a replay gets "Watch at this span" (FR-16). */
    replayLinks?: boolean
    /** The id of the span at the playhead of the replay beside it: it has a highlight (FR-18). */
    current?: string
  }
}> {
  /** Scrolls the selected span into view. */
  reveal = modifier((element: HTMLElement, [selected]: [string | undefined]) => {
    if (!selected) return
    element.querySelector('[data-selected]')?.scrollIntoView({ block: 'nearest' })
  })

  pick = (spanId: string) => this.args.onSelect?.(spanId)

  get rows(): Row[] {
    const spans = this.args.spans
    if (spans.length === 0) return []
    const start = Math.min(...spans.map(nanos))
    const end = Math.max(...spans.map(s => nanos(s) + s.durationNs))
    const total = Math.max(end - start, 1)
    const ids = new Set(spans.map(s => s.spanId))
    const children = new Map<string, SpanRecord[]>()
    for (const s of spans) {
      const parent = ids.has(s.parentSpanId) ? s.parentSpanId : ''
      children.set(parent, [...(children.get(parent) ?? []), s])
    }
    const rows: Row[] = []
    const walk = (parent: string, depth: number) => {
      const list = [...(children.get(parent) ?? [])].sort((a, b) => nanos(a) - nanos(b))
      for (const span of list) {
        const left = ((nanos(span) - start) / total) * 100
        const width = Math.max((span.durationNs / total) * 100, 0.5)
        rows.push({
          span,
          depth,
          bar: htmlSafe(`margin-left: ${left.toFixed(2)}%; width: ${width.toFixed(2)}%`),
          indent: htmlSafe(`padding-left: ${depth * 1.25}rem`),
          duration: ms(span.durationNs),
          ai: aiSummary(span.attributes),
        })
        walk(span.spanId, depth + 1)
      }
    }
    walk('', 0)
    return rows
  }

  <template>
    <section class="bd-card bd-waterfall" role="region" aria-label="Trace waterfall" ...attributes>
      <ol class="bd-waterfall-rows" {{this.reveal @selected}}>
        {{#each this.rows as |r|}}
          <li class="bd-waterfall-row" data-status={{r.span.statusCode}} data-depth={{r.depth}} data-selected={{if (isSelected r.span @selected) "true"}} data-current={{if (isSelected r.span @current) "true"}} aria-current={{if (isSelected r.span @selected) "true"}}>
            <span class="bd-waterfall-name" style={{r.indent}}>
              {{#if @onSelect}}
                <button type="button" class="bd-waterfall-pick bd-mono" data-test-pick-span={{r.span.name}} aria-pressed={{if (isSelected r.span @selected) "true" "false"}} {{on "click" (fn this.pick r.span.spanId)}}>{{r.span.name}}</button>
              {{else}}
                <span class="bd-mono">{{r.span.name}}</span>
              {{/if}}
              {{#if @replayLinks}}
                {{#if (replayOf r.span)}}
                  <LinkTo @route="replay" @model={{replayOf r.span}} @query={{hash at=r.span.timestamp row=r.span.spanId t=null tab=null}} class="bd-waterfall-watch" aria-label="Watch at this span: {{r.span.name}}" data-test-watch-at-span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg></LinkTo>
                {{/if}}
              {{/if}}
              <span class="bd-muted">{{r.span.serviceName}}</span>
              {{#if r.ai}}<span class="bd-waterfall-ai">{{r.ai}}</span>{{/if}}
            </span>
            <span class="bd-waterfall-track"><span class="bd-waterfall-bar" style={{r.bar}}></span></span>
            <span class="bd-waterfall-duration">{{r.duration}}</span>
          </li>
        {{/each}}
      </ol>
    </section>
  </template>
}
