import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import { Button } from '@ember-joinery/ember'

import { DETECTOR_NAMES, RuleRow } from '../observe.ts'
import type { MatcherKind, RedactAction } from '../observe.ts'

interface Signature {
  Element: HTMLDivElement
  Args: {
    value: RuleRow[] | null | undefined
    onChange: (rows: RuleRow[]) => void
    id?: string
    disabled?: boolean
    invalid?: boolean
    describedBy?: string
  }
}

const KINDS: { kind: MatcherKind; label: string }[] = [
  { kind: 'keys', label: 'Keys' },
  { kind: 'detect', label: 'Detectors' },
  { kind: 'pattern', label: 'Pattern' },
]
const ACTIONS: RedactAction[] = ['drop', 'mask', 'hash']

const PLACEHOLDER: Record<MatcherKind, string> = {
  keys: 'password, token',
  detect: DETECTOR_NAMES.slice(0, 3).join(', '),
  pattern: 'ORD-[0-9]{6}',
}

const eq = (a: unknown, b: unknown) => a === b
const plusOne = (i: number) => i + 1
const placeholder = (kind: MatcherKind) => PLACEHOLDER[kind]

/**
 * The redaction rules as rows (OBSERVE.md section 4.1): an id, a matcher (keys, detectors or a
 * pattern), the text of the matcher, and an action. The rules apply in this order. It is a
 * Formwright control: `<f.Field @for="rules" @control={{RedactRulesControl}}>`.
 */
export default class RedactRulesControl extends Component<Signature> {
  get rows(): RuleRow[] {
    return this.args.value ?? []
  }

  /** Each edit gives a new array, so the form checks the rules again. */
  changed = () => this.args.onChange([...this.rows])

  add = () => this.args.onChange([...this.rows, new RuleRow(`rule-${this.rows.length + 1}`)])

  remove = (row: RuleRow) => this.args.onChange(this.rows.filter(r => r !== row))

  setId = (row: RuleRow, event: Event) => {
    row.id = (event.target as HTMLInputElement).value
    this.changed()
  }

  setKind = (row: RuleRow, event: Event) => {
    row.kind = (event.target as HTMLSelectElement).value as MatcherKind
    this.changed()
  }

  setValue = (row: RuleRow, event: Event) => {
    row.value = (event.target as HTMLInputElement).value
    this.changed()
  }

  setAction = (row: RuleRow, event: Event) => {
    row.action = (event.target as HTMLSelectElement).value as RedactAction
    this.changed()
  }

  <template>
    <div class="bd-redact-rules" role="group" aria-label="Redaction rules" aria-describedby={{@describedBy}} ...attributes>
      {{#if this.rows.length}}
        <ol class="bd-rules">
          {{#each this.rows as |row i|}}
            <li class="bd-rule bd-redact-row" aria-label="Rule {{plusOne i}}">
              <span class="bd-rule-number" aria-hidden="true">{{plusOne i}}</span>
              <input class="bd-input bd-mono" aria-label="Id of rule {{plusOne i}}" value={{row.id}} disabled={{@disabled}} {{on "input" (fn this.setId row)}} />
              <select class="bd-select" aria-label="Matcher of rule {{plusOne i}}" disabled={{@disabled}} {{on "change" (fn this.setKind row)}}>
                {{#each KINDS as |k|}}
                  <option value={{k.kind}} selected={{eq k.kind row.kind}}>{{k.label}}</option>
                {{/each}}
              </select>
              <input class="bd-input bd-mono" aria-label="Value of rule {{plusOne i}}" placeholder={{placeholder row.kind}} value={{row.value}} disabled={{@disabled}} {{on "input" (fn this.setValue row)}} />
              <select class="bd-select" aria-label="Action of rule {{plusOne i}}" disabled={{@disabled}} {{on "change" (fn this.setAction row)}}>
                {{#each ACTIONS as |a|}}
                  <option value={{a}} selected={{eq a row.action}}>{{a}}</option>
                {{/each}}
              </select>
              <Button @variant="ghost" @size="sm" aria-label="Remove rule {{plusOne i}}" disabled={{@disabled}} {{on "click" (fn this.remove row)}}>Remove</Button>
            </li>
          {{/each}}
        </ol>
      {{else}}
        <p class="bd-muted">No redaction rules. The SDKs and the Collector send attributes as they are.</p>
      {{/if}}
      <Button @variant="outline" @size="sm" disabled={{@disabled}} {{on "click" this.add}}>Add a rule</Button>
    </div>
  </template>
}
