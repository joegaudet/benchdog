import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import { Button } from '@ember-joinery/ember'

import { ConditionRow } from '../observe.ts'
import type { ConditionKind } from '../observe.ts'

interface Signature {
  Element: HTMLDivElement
  Args: {
    value: ConditionRow[] | null | undefined
    onChange: (rows: ConditionRow[]) => void
    id?: string
    disabled?: boolean
    invalid?: boolean
    describedBy?: string
  }
}

const KINDS: { value: ConditionKind; label: string }[] = [
  { value: 'issue.new', label: 'A new issue' },
  { value: 'issue.regressed', label: 'An issue regressed' },
  { value: 'errors', label: 'Errors above' },
  { value: 'latency', label: 'p95 latency above (ms)' },
  { value: 'vital', label: 'p75 web vital above' },
  { value: 'guardrail', label: 'An experiment guardrail is harmful' },
]
const VITALS = ['LCP', 'CLS', 'INP']

const eq = (a: unknown, b: unknown) => a === b
const plusOne = (i: number) => i + 1
const hasThreshold = (kind: ConditionKind) => kind === 'errors' || kind === 'latency' || kind === 'vital'

type Field = 'kind' | 'threshold' | 'span' | 'vital'

/**
 * The conditions of an alert rule: one row for each, with a threshold when the kind has one. The
 * rule sends an alert when one of them holds. It is a Formwright control.
 */
export default class AlertConditionsControl extends Component<Signature> {
  get rows(): ConditionRow[] {
    return this.args.value ?? []
  }

  add = () => this.args.onChange([...this.rows, new ConditionRow('errors')])

  remove = (row: ConditionRow) => this.args.onChange(this.rows.filter(r => r !== row))

  set = (row: ConditionRow, field: Field, event: Event) => {
    const value = (event.target as HTMLInputElement | HTMLSelectElement).value
    ;(row as unknown as Record<Field, string>)[field] = value
    this.args.onChange([...this.rows])
  }

  <template>
    <div class="bd-metric-rows" role="group" aria-label="Conditions" aria-describedby={{@describedBy}} ...attributes>
      <ol class="bd-rules">
        {{#each this.rows as |row i|}}
          <li class="bd-rule bd-metric-row" aria-label="Condition {{plusOne i}}">
            <select class="bd-select" aria-label="Kind of condition {{plusOne i}}" disabled={{@disabled}} {{on "change" (fn this.set row "kind")}}>
              {{#each KINDS as |k|}}
                <option value={{k.value}} selected={{eq k.value row.kind}}>{{k.label}}</option>
              {{/each}}
            </select>
            {{#if (eq row.kind "vital")}}
              <select class="bd-select" aria-label="Vital of condition {{plusOne i}}" disabled={{@disabled}} {{on "change" (fn this.set row "vital")}}>
                {{#each VITALS as |v|}}
                  <option value={{v}} selected={{eq v row.vital}}>{{v}}</option>
                {{/each}}
              </select>
            {{/if}}
            {{#if (eq row.kind "latency")}}
              <input class="bd-input bd-mono" aria-label="Span of condition {{plusOne i}}" placeholder="All spans" value={{row.span}} disabled={{@disabled}} {{on "input" (fn this.set row "span")}} />
            {{/if}}
            {{#if (hasThreshold row.kind)}}
              <input class="bd-input" type="number" min="0" step="any" aria-label="Threshold of condition {{plusOne i}}" value={{row.threshold}} disabled={{@disabled}} {{on "input" (fn this.set row "threshold")}} />
            {{/if}}
            <Button @variant="ghost" @size="sm" aria-label="Remove condition {{plusOne i}}" disabled={{@disabled}} {{on "click" (fn this.remove row)}}>Remove</Button>
          </li>
        {{/each}}
      </ol>
      <Button @variant="outline" @size="sm" disabled={{@disabled}} {{on "click" this.add}}>Add a condition</Button>
    </div>
  </template>
}
