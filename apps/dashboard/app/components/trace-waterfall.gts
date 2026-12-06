import Component from '@glimmer/component'
import { htmlSafe } from '@ember/template'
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

/**
 * The spans of a trace as a waterfall: each child under its parent, in start order, with a bar
 * for its time in the trace. AI spans show the model, the tokens and the cost.
 */
export default class TraceWaterfall extends Component<{
  Element: HTMLElement
  Args: { spans: SpanRecord[] }
}> {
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
      <ol class="bd-waterfall-rows">
        {{#each this.rows as |r|}}
          <li class="bd-waterfall-row" data-status={{r.span.statusCode}} data-depth={{r.depth}}>
            <span class="bd-waterfall-name" style={{r.indent}}>
              <span class="bd-mono">{{r.span.name}}</span>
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
