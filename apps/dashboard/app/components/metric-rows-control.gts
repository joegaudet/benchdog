import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import { Button } from '@ember-joinery/ember'
import type { Metric } from '@benchdog-ts/core'

import { MetricRow } from '../observe.ts'

interface Signature {
  Element: HTMLDivElement
  Args: {
    value: MetricRow[] | null | undefined
    onChange: (rows: MetricRow[]) => void
    id?: string
    disabled?: boolean
    invalid?: boolean
    describedBy?: string
  }
}

const AGGREGATES: { value: Metric['aggregate']; label: string }[] = [
  { value: 'conversion', label: 'Conversion' },
  { value: 'count', label: 'Count' },
  { value: 'sum', label: 'Sum of a property' },
]
const DIRECTIONS: { value: Metric['direction']; label: string }[] = [
  { value: 'increase', label: 'Higher is better' },
  { value: 'decrease', label: 'Lower is better' },
]

const eq = (a: unknown, b: unknown) => a === b
const plusOne = (i: number) => i + 1
const roleOf = (i: number) => (i === 0 ? 'Primary' : 'Guardrail')

type Field = 'id' | 'event' | 'aggregate' | 'property' | 'windowDays' | 'direction'

/**
 * The metric builder: one row for each metric, an event and an aggregate over a window. The
 * first row is the primary metric. The other rows are guardrails. It is a Formwright control.
 */
export default class MetricRowsControl extends Component<Signature> {
  get rows(): MetricRow[] {
    return this.args.value ?? []
  }

  add = () => this.args.onChange([...this.rows, new MetricRow({ direction: 'decrease' })])

  remove = (row: MetricRow) => this.args.onChange(this.rows.filter(r => r !== row))

  set = (row: MetricRow, field: Field, event: Event) => {
    const value = (event.target as HTMLInputElement | HTMLSelectElement).value
    ;(row as unknown as Record<Field, string>)[field] = value
    this.args.onChange([...this.rows])
  }

  <template>
    <div class="bd-metric-rows" role="group" aria-label="Metrics" aria-describedby={{@describedBy}} ...attributes>
      <ol class="bd-rules">
        {{#each this.rows as |row i|}}
          <li class="bd-rule bd-metric-row" aria-label="Metric {{plusOne i}}">
            <span class="bd-pill" data-tone={{if (eq i 0) "on" "off"}}>{{roleOf i}}</span>
            <input class="bd-input bd-mono" aria-label="Id of metric {{plusOne i}}" value={{row.id}} disabled={{@disabled}} {{on "input" (fn this.set row "id")}} />
            <input class="bd-input bd-mono" aria-label="Event of metric {{plusOne i}}" placeholder="checkout.completed" value={{row.event}} disabled={{@disabled}} {{on "input" (fn this.set row "event")}} />
            <select class="bd-select" aria-label="Aggregate of metric {{plusOne i}}" disabled={{@disabled}} {{on "change" (fn this.set row "aggregate")}}>
              {{#each AGGREGATES as |a|}}
                <option value={{a.value}} selected={{eq a.value row.aggregate}}>{{a.label}}</option>
              {{/each}}
            </select>
            {{#if (eq row.aggregate "sum")}}
              <input class="bd-input bd-mono" aria-label="Property of metric {{plusOne i}}" placeholder="total" value={{row.property}} disabled={{@disabled}} {{on "input" (fn this.set row "property")}} />
            {{/if}}
            <input class="bd-input" type="number" min="1" max="90" aria-label="Window of metric {{plusOne i}} in days" value={{row.windowDays}} disabled={{@disabled}} {{on "input" (fn this.set row "windowDays")}} />
            <select class="bd-select" aria-label="Direction of metric {{plusOne i}}" disabled={{@disabled}} {{on "change" (fn this.set row "direction")}}>
              {{#each DIRECTIONS as |d|}}
                <option value={{d.value}} selected={{eq d.value row.direction}}>{{d.label}}</option>
              {{/each}}
            </select>
            {{#if i}}
              <Button @variant="ghost" @size="sm" aria-label="Remove metric {{plusOne i}}" disabled={{@disabled}} {{on "click" (fn this.remove row)}}>Remove</Button>
            {{/if}}
          </li>
        {{/each}}
      </ol>
      <Button @variant="outline" @size="sm" disabled={{@disabled}} {{on "click" this.add}}>Add a guardrail</Button>
    </div>
  </template>
}
