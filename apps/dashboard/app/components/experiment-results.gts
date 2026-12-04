import type { TOC } from '@ember/component/template-only'
import Component from '@glimmer/component'
import { Alert } from '@ember-joinery/ember'
import type { GridRow, LatticeCellSignature } from '@ember-lattice/ember'

import type { ExperimentResults as Results, ResultComparison } from '../services/api.ts'
import DataGrid from './data-grid.gts'
import type { DataColumn } from './data-grid.gts'

/** The value of a cell with no number: it shows no text. */
const NONE = Number.NEGATIVE_INFINITY
const fixed = (n: unknown) => (n === NONE ? '' : Number.isFinite(n) ? (n as number).toFixed(2) : String(n))
const pValue = (p: unknown) => (p === NONE ? '' : (p as number) < 0.001 ? '< 0.001' : (p as number).toFixed(3))
const result = (row: GridRow) => row.original as ResultRow

function verdict(role: string, c: ResultComparison): string {
  if (!c.ready) return 'Not enough data'
  if (c.harmful) return 'Harmful'
  if (!c.significant) return 'No clear effect'
  return role === 'primary' ? (c.effect > 0 ? 'Better' : 'Worse') : 'Changed'
}

interface ResultRow {
  role: string
  metric: string
  variant: string
  control: number
  treatment: number
  effect: number
  /** The low end of the interval: the interval column sorts on it. */
  low: number
  interval: string
  p: number
  verdict: string
}

/** The role of the metric, and its ID in the mono font. */
const MetricCell: TOC<LatticeCellSignature> = <template>
  {{#let (result @row) as |r|}}<span>{{r.role}} <span class="bd-mono">{{r.metric}}</span></span>{{/let}}
</template>

/** The interval as text. The column sorts on its low end. */
const IntervalCell: TOC<LatticeCellSignature> = <template>{{#let (result @row) as |r|}}{{r.interval}}{{/let}}</template>

const columns: DataColumn<ResultRow>[] = [
  { id: 'metric', header: 'Metric', value: r => `${r.role} ${r.metric}`, cell: MetricCell, flex: 2, minSize: 176 },
  { id: 'variant', header: 'Variant', value: r => r.variant, mono: true },
  { id: 'control', header: 'Control', value: r => r.control, format: fixed, align: 'end' },
  { id: 'treatment', header: 'Treatment', value: r => r.treatment, format: fixed, align: 'end', minSize: 104 },
  { id: 'effect', header: 'Effect', value: r => r.effect, format: fixed, align: 'end' },
  { id: 'interval', header: 'Interval', value: r => r.low, cell: IntervalCell, flex: 2, minSize: 144 },
  { id: 'p', header: 'p', value: r => r.p, format: pValue, align: 'end', minSize: 72 },
  { id: 'verdict', header: 'Verdict', value: r => r.verdict, minSize: 136 },
]

/**
 * The results of an experiment: a row for each metric and treatment, with the effect, its
 * always-valid interval and p-value, and a verdict. A sample ratio mismatch shows an alert.
 */
export default class ExperimentResults extends Component<{ Element: HTMLDivElement; Args: { results: Results } }> {
  get rows(): ResultRow[] {
    return this.args.results.metrics.flatMap(m =>
      m.comparisons.map(c => ({
        role: m.role === 'primary' ? 'Primary' : 'Guardrail',
        metric: m.id,
        variant: c.variant,
        control: c.control.mean,
        treatment: c.treatment.mean,
        // A comparison that is not ready has no effect, interval or p: NONE, the lowest value.
        effect: c.ready ? c.effect : NONE,
        low: c.ready ? c.interval[0] : NONE,
        interval: c.ready ? `${fixed(c.interval[0])} to ${fixed(c.interval[1])}` : '',
        p: c.ready ? c.p : NONE,
        verdict: verdict(m.role, c),
      })),
    )
  }

  get arms() {
    return Object.entries(this.args.results.arms).map(([variant, n]) => `${variant}: ${n}`).join(', ')
  }

  <template>
    <div class="bd-experiment-results" role="region" aria-label="Experiment results" ...attributes>
      {{#if @results.srm.mismatch}}
        <Alert @variant="destructive" as |a|>
          <a.Title>Sample ratio mismatch</a.Title>
          <a.Description>The exposures do not match the planned split. Do not trust these results: check the assignment and the logging.</a.Description>
        </Alert>
      {{/if}}
      <p class="bd-muted">Units: {{this.arms}}</p>
      <DataGrid @label="Metrics" @rows={{this.rows}} @columns={{columns}} />
    </div>
  </template>
}
