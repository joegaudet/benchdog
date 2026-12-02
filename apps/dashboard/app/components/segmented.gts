import type { TOC } from '@ember/component/template-only'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'

const eq = (a: unknown, b: unknown) => a === b

interface Signature<T extends string> {
  Element: HTMLDivElement
  Args: {
    value: T
    /** A `disabled` option stays in the tab order, so `describedBy` can say why it is off. */
    options: readonly { value: T; label: string; disabled?: boolean; describedBy?: string }[]
    onChange: (value: T) => void
  }
}

/**
 * A toggle with one button for each option. Each button has `aria-pressed`. Give the group a name
 * with `aria-label`. The owner of `@onChange` must ignore a disabled option. Joinery's ToggleGroup with one value is a radio group, so it is not used here.
 */
const Segmented: TOC<Signature<string>> = <template>
  <div class="bd-segmented" role="group" ...attributes>
    {{#each @options as |o|}}
      <button
        type="button"
        aria-pressed={{if (eq o.value @value) "true" "false"}}
        aria-disabled={{if o.disabled "true"}}
        aria-describedby={{o.describedBy}}
        data-test-option={{o.value}}
        {{on "click" (fn @onChange o.value)}}
      >{{o.label}}</button>
    {{/each}}
  </div>
</template>

export default Segmented
