// The custom Formwright controls of the flag form. A field passes each control its wiring
// (`@id`, `@value`, `@onChange`, `@disabled`, …), as it does for the built-in controls.
import type { TOC } from '@ember/component/template-only'
import { array, fn } from '@ember/helper'
import { Checkbox, Input, Slider, Switch } from '@ember-joinery/ember'
import type { ControlSignature, FieldLayoutSignature } from '@ember-formwright/ember'

import type { AudienceGroup } from '../services/api.ts'

const isTrue = (value: unknown) => value === true

/** A Joinery switch. The field's label points at it. */
export const SwitchControl: TOC<ControlSignature<boolean>> = <template>
  <Switch
    id={{@id}}
    aria-describedby={{@describedBy}}
    @checked={{isTrue @value}}
    @onCheckedChange={{@onChange}}
    @disabled={{@disabled}}
  />
</template>

/** The label and the hint at the start of the row, and the control at the end. */
export const SwitchLayout: TOC<FieldLayoutSignature> = <template>
  <div class="bd-switch-text">
    <@parts.Label />
    <@parts.Hint />
  </div>
  <@parts.Control as |control|>{{yield control}}</@parts.Control>
  <@parts.Errors />
</template>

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

type GroupsSignature = ControlSignature<string[], { options?: readonly AudienceGroup[] }>

/** One check box row for each group. `@options` has the groups to show. */
export const GroupsControl: TOC<GroupsSignature> = <template>
  {{! The label of the field has no input to point at. It gets the focus of the list. }}
  <div class="bd-groups" id={{@id}} tabindex="-1" role="group" aria-label={{@label}} aria-describedby={{@describedBy}}>
    {{#each @options key="key" as |g|}}
      <div>
        <label class="bd-group-row" data-on={{if (has @value g.key) "true"}} data-test-group={{g.key}}>
          <Checkbox
            @checked={{has @value g.key}}
            @onCheckedChange={{fn toggle @value @onChange g.key}}
            @disabled={{@disabled}}
          />
          <span class="bd-mono bd-group-key">{{g.key}}</span>
          <span class="bd-group-about">{{g.description}}</span>
          {{#if g.registered}}
            <span class="bd-group-source" data-test-group-source>in code</span>
          {{else}}
            <span class="bd-group-source bd-group-unknown" data-test-group-source>not registered in code</span>
          {{/if}}
        </label>
      </div>
    {{else}}
      <div class="bd-muted">No groups. Your app registers its groups in code.</div>
    {{/each}}
  </div>
</template>

const clamp = (value: number | null | undefined) =>
  Math.min(100, Math.max(0, Number.isFinite(value) ? value! : 0))
const text = (value: number | null | undefined) => (value == null ? '' : String(value))
const first = (onChange: (value: number | null) => void, values: number[]) => onChange(values[0]!)
const parse = (onChange: (value: number | null) => void, typed: string) =>
  onChange(typed.trim() === '' ? null : Number(typed))
const thumbLabel = (label: string | undefined) => label

type PercentSignature = ControlSignature<
  number | null,
  { min?: number | string; max?: number | string; step?: number | string }
>

/** A slider in steps of 1, tied to a number field that takes the finer `@step`. */
export const PercentControl: TOC<PercentSignature> = <template>
  <div class="bd-percent">
    <Slider
      @value={{array (clamp @value)}}
      @onValueChange={{fn first @onChange}}
      @min={{0}}
      @max={{100}}
      @step={{1}}
      @disabled={{@disabled}}
      @getThumbLabel={{fn thumbLabel @label}}
    />
    <span class="bd-percent-number">
      <Input
        id={{@id}}
        type="number"
        inputmode="decimal"
        min={{@min}}
        max={{@max}}
        step={{@step}}
        aria-describedby={{@describedBy}}
        aria-invalid={{if @invalid "true"}}
        disabled={{@disabled}}
        @value={{text @value}}
        @onValueChange={{fn parse @onChange}}
      />
      <span class="bd-muted" aria-hidden="true">%</span>
    </span>
  </div>
</template>
