// The Formwright controls of the capture rules (FR-15): the console levels as check boxes, and a
// list of text rows for the network allow list and the header list.
import Component from '@glimmer/component'
import type { TOC } from '@ember/component/template-only'
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import { Button, Checkbox, Input } from '@ember-joinery/ember'
import type { ControlSignature } from '@ember-formwright/ember'

const LEVELS = [
  { key: 'debug', label: 'debug' },
  { key: 'log', label: 'log' },
  { key: 'info', label: 'info' },
  { key: 'warn', label: 'warn' },
  { key: 'error', label: 'error' },
]

const has = (value: string[] | null | undefined, key: string) => (value ?? []).includes(key)
const toggle = (
  value: string[] | null | undefined,
  onChange: (value: string[]) => void,
  key: string,
  checked: unknown,
) => {
  const rest = (value ?? []).filter(k => k !== key)
  onChange(checked === true ? [...rest, key] : rest)
}

/** One check box for each console level. */
export const ConsoleLevelsControl: TOC<ControlSignature<string[]>> = <template>
  <div class="bd-levels" id={{@id}} tabindex="-1" role="group" aria-label={{@label}} aria-describedby={{@describedBy}}>
    {{#each LEVELS as |l|}}
      <label class="bd-level-row" data-test-level={{l.key}}>
        <Checkbox
          @checked={{has @value l.key}}
          @onCheckedChange={{fn toggle @value @onChange l.key}}
          @disabled={{@disabled}}
          aria-label="Record console.{{l.key}}"
        />
        <span class="bd-mono">{{l.label}}</span>
      </label>
    {{/each}}
  </div>
</template>

const plusOne = (i: number) => i + 1

/**
 * A list of text rows: one text field for each value, a button to remove it, and a button to add
 * one. `@noun` names a row ("URL" gives "URL 1" and "Add a URL").
 */
export class TextRowsControl extends Component<
  ControlSignature<string[], { noun?: string; placeholder?: string }>
> {
  get rows(): string[] {
    return this.args.value ?? []
  }

  get noun() {
    return this.args.noun ?? 'value'
  }

  set = (at: number, event: Event) => {
    const rows = [...this.rows]
    rows[at] = (event.target as HTMLInputElement).value
    this.args.onChange(rows)
  }

  add = () => this.args.onChange([...this.rows, ''])

  remove = (at: number) => this.args.onChange(this.rows.filter((_, i) => i !== at))

  <template>
    <div class="bd-rows" id={{@id}} tabindex="-1" role="group" aria-label={{@label}} aria-describedby={{@describedBy}}>
      <ul class="bd-row-list">
        {{#each this.rows as |row i|}}
          <li class="bd-row">
            <Input
              value={{row}}
              placeholder={{@placeholder}}
              aria-label="{{this.noun}} {{plusOne i}}"
              aria-invalid={{if @invalid "true"}}
              disabled={{@disabled}}
              {{on "input" (fn this.set i)}}
            />
            <Button @variant="ghost" type="button" aria-label="Remove {{this.noun}} {{plusOne i}}" {{on "click" (fn this.remove i)}}>Remove</Button>
          </li>
        {{/each}}
      </ul>
      <Button @variant="outline" type="button" {{on "click" this.add}}>Add a {{this.noun}}</Button>
    </div>
  </template>
}
