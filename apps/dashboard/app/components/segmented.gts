import type { TOC } from '@ember/component/template-only'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'

const eq = (a: unknown, b: unknown) => a === b

interface Signature<T extends string> {
  Element: HTMLDivElement
  Args: {
    value: T
    options: readonly { value: T; label: string }[]
    onChange: (value: T) => void
  }
}

/**
 * A toggle with one button for each option. Each button has `aria-pressed`. Give the group a name
 * with `aria-label`. Joinery's ToggleGroup with one value is a radio group, so it is not used here.
 */
const Segmented: TOC<Signature<string>> = <template>
  <div class="bd-segmented" role="group" ...attributes>
    {{#each @options as |o|}}
      <button
        type="button"
        aria-pressed={{if (eq o.value @value) "true" "false"}}
        data-test-option={{o.value}}
        {{on "click" (fn @onChange o.value)}}
      >{{o.label}}</button>
    {{/each}}
  </div>
</template>

export default Segmented
