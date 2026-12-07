import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { Inspector, type InspectorPaneParts } from '@ember-joinery/ember'

/** An element that uses a key for itself: a field, a button, a link or a menu. */
const OWNS_KEYS = 'input, textarea, select, button, a[href], [contenteditable], [role="menu"], [role="listbox"]'

/**
 * A list and its inspector (the console workspace PRD, FR-1 to FR-3, NFR-2): the Joinery
 * `<Inspector @name="list">`. The `list` block is the centre pane. The `pane` block shows the
 * selected row, and is there only while a row is selected.
 *
 * Keys, with the focus in the list or the pane: Esc closes the pane, J and K select the next and
 * the previous row of `@ids`, and Enter in the pane opens the full page (`@onOpen`). Below 768 px
 * the pane is a bottom sheet, which closes itself on Esc.
 *
 *   <ListInspector @label="Issue" @selected={{sel}} @ids={{ids}} @onSelect={{select}}
 *     @onClose={{close}} @onOpen={{open}}>
 *     <:list>…grid…</:list>
 *     <:pane as |pane|><pane.Header><pane.Title>…</pane.Title></pane.Header>…</:pane>
 *   </ListInspector>
 */
export default class ListInspector extends Component<{
  Element: HTMLDivElement
  Args: {
    /** The name of the pane for assistive technology, such as `Issue`. */
    label: string
    /** The id of the selected row, or `''`. */
    selected: string
    /** The ids of the rows in list order, for J and K. */
    ids: readonly string[]
    onSelect: (id: string) => void
    onClose: () => void
    /** Opens the full page of the selected row. */
    onOpen?: () => void
  }
  Blocks: { list: []; pane: [InspectorPaneParts] }
}> {
  get isOpen() {
    return Boolean(this.args.selected)
  }

  change = (open: boolean) => {
    if (!open) this.args.onClose()
  }

  move(step: number) {
    const { ids, selected } = this.args
    if (!ids.length) return
    const at = ids.indexOf(selected)
    const next = at < 0 ? (step > 0 ? 0 : ids.length - 1) : at + step
    if (next >= 0 && next < ids.length) this.args.onSelect(ids[next]!)
  }

  keydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
    const target = event.target as HTMLElement
    if (event.key === 'Escape' && this.isOpen) {
      event.preventDefault()
      this.args.onClose()
      return
    }
    if (target.closest(OWNS_KEYS)) return
    const key = event.key.toLowerCase()
    if (key === 'j' || key === 'k') {
      event.preventDefault()
      this.move(key === 'j' ? 1 : -1)
    } else if (event.key === 'Enter' && target.closest('[data-jn-inspector-pane]')) {
      event.preventDefault()
      this.args.onOpen?.()
    }
  }

  <template>
    <Inspector
      @name="list"
      @open={{this.isOpen}}
      @onOpenChange={{this.change}}
      @resizable={{true}}
      @defaultWidth={{400}}
      @maxWidth={{640}}
      @cookieName={{false}}
      class="bd-list-inspector"
      data-test-list-inspector
      {{on "keydown" this.keydown}}
      ...attributes
      as |inspector|
    >
      <inspector.Content class="bd-list-inspector-content">{{yield to="list"}}</inspector.Content>
      {{#if this.isOpen}}
        <inspector.Pane @label={{@label}} class="bd-list-inspector-pane" tabindex="-1" as |pane|>
          {{yield pane to="pane"}}
        </inspector.Pane>
      {{/if}}
    </Inspector>
  </template>
}
