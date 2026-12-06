import Component from '@glimmer/component'
import { Alert } from '@ember-joinery/ember'

import type { ExperimentResults as Results, ResultComparison } from '../services/api.ts'

const fixed = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : String(n))
const pValue = (p: number) => (p < 0.001 ? '< 0.001' : p.toFixed(3))

function verdict(role: string, c: ResultComparison): string {
  if (!c.ready) return 'Not enough data'
  if (c.harmful) return 'Harmful'
  if (!c.significant) return 'No clear effect'
  return role === 'primary' ? (c.effect > 0 ? 'Better' : 'Worse') : 'Changed'
}

/**
 * The results of an experiment: a row for each metric and treatment, with the effect, its
 * always-valid interval and p-value, and a verdict. A sample ratio mismatch shows an alert.
 */
export default class ExperimentResults extends Component<{ Element: HTMLDivElement; Args: { results: Results } }> {
  get rows() {
    return this.args.results.metrics.flatMap(m =>
      m.comparisons.map(c => ({
        role: m.role === 'primary' ? 'Primary' : 'Guardrail',
        metric: m.id,
        variant: c.variant,
        control: fixed(c.control.mean),
        treatment: fixed(c.treatment.mean),
        effect: c.ready ? fixed(c.effect) : '',
        interval: c.ready ? `${fixed(c.interval[0])} to ${fixed(c.interval[1])}` : '',
        p: c.ready ? pValue(c.p) : '',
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
      <table class="bd-table" aria-label="Metrics">
        <thead>
          <tr><th scope="col">Metric</th><th scope="col">Variant</th><th scope="col">Control</th><th scope="col">Treatment</th><th scope="col">Effect</th><th scope="col">Interval</th><th scope="col">p</th><th scope="col">Verdict</th></tr>
        </thead>
        <tbody>
          {{#each this.rows as |r|}}
            <tr>
              <td>{{r.role}} <span class="bd-mono">{{r.metric}}</span></td>
              <td class="bd-mono">{{r.variant}}</td>
              <td>{{r.control}}</td>
              <td>{{r.treatment}}</td>
              <td>{{r.effect}}</td>
              <td>{{r.interval}}</td>
              <td>{{r.p}}</td>
              <td>{{r.verdict}}</td>
            </tr>
          {{/each}}
        </tbody>
      </table>
    </div>
  </template>
}
