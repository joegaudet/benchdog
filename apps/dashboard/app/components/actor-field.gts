import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import { guidFor } from '@ember/object/internals'
import type Owner from '@ember/owner'

import type ApiService from '../services/api.ts'
import type { ActorMatch } from '../services/api.ts'

/** The ids in typed or pasted text: one on each line, or with commas between them. */
const split = (text: string): string[] =>
  text
    .split(/[\n,]/)
    .map(s => s.trim())
    .filter(Boolean)

/** `user:42` is the type `user` and the id `42`. An id with no colon has no type. */
const parts = (key: string) => {
  const i = key.indexOf(':')
  return i < 0 ? { type: '', id: key } : { type: key.slice(0, i), id: key.slice(i + 1) }
}
const eq = (a: unknown, b: unknown) => a === b
const optionId = (list: string, i: number) => `${list}-${i}`

interface Signature {
  Element: HTMLDivElement
  Args: {
    /** The ids, for example `user:42`. */
    value: string[] | null | undefined
    onChange: (value: string[]) => void
    /** Find actors by name, and show the name of each id. Default: ids only, with no list. */
    lookup?: boolean
    /** The id of the text input, for a `<label for>`. */
    id?: string
    disabled?: boolean
    invalid?: boolean
    describedBy?: string
    placeholder?: string
  }
}

/**
 * A chip field for actor ids. Enter adds the typed id, a paste adds a list, and Backspace in the
 * empty input removes the last chip. With `@lookup`, typed text opens a list of actors from
 * `GET /actors`. It is also a Formwright control: `<f.Field @control={{ActorField}}>`.
 */
export default class ActorField extends Component<Signature> {
  @service declare api: ApiService

  @tracked text = ''
  @tracked matches: ActorMatch[] = []
  @tracked active = -1
  @tracked open = false
  @tracked names: Record<string, string> = {}
  listId = `${guidFor(this)}-list`
  #search = 0

  constructor(owner: Owner, args: Signature['Args']) {
    super(owner, args)
    void this.#resolve(this.value)
  }

  get value(): string[] {
    return this.args.value ?? []
  }

  get tokens() {
    return this.value.map(key => ({ key, ...parts(key), name: this.names[key] }))
  }

  get suggestions() {
    return this.matches
      .filter(m => !this.value.includes(m.id))
      .map(m => ({ match: m, ...parts(m.id) }))
  }

  get showList() {
    return this.args.lookup === true && this.open && this.text.trim() !== ''
  }

  get hasOptions() {
    return this.showList && this.suggestions.length > 0
  }

  get activeId() {
    return this.showList && this.active >= 0 ? optionId(this.listId, this.active) : undefined
  }

  /** Gets the names of ids. A lookup that fails leaves the ids with no name. */
  async #resolve(ids: string[]) {
    // shortcut: the API reads 50 ids for each request, add pages if lists get longer.
    const unknown = ids.filter(id => !(id in this.names))
    if (!this.args.lookup || unknown.length === 0) return
    const found = await this.api.actors({ ids: unknown }).catch(() => [])
    if (this.isDestroying) return
    this.names = {
      ...this.names,
      ...Object.fromEntries(found.filter(a => a.name).map(a => [a.id, a.name!])),
    }
  }

  #add(ids: string[]) {
    const next = [...new Set([...this.value, ...ids])]
    if (next.length !== this.value.length) this.args.onChange(next)
    this.text = ''
    this.matches = []
    this.active = -1
    void this.#resolve(ids)
  }

  pick = (match: ActorMatch) => {
    if (match.name) this.names = { ...this.names, [match.id]: match.name }
    this.#add([match.id])
  }

  remove = (key: string) => this.args.onChange(this.value.filter(v => v !== key))

  onInput = async (event: Event) => {
    this.text = (event.target as HTMLInputElement).value
    this.active = -1
    this.open = true
    const run = ++this.#search
    const q = this.text.trim()
    if (!this.args.lookup || !q) {
      this.matches = []
      return
    }
    const found = await this.api.actors({ q }).catch(() => [])
    // A slow answer must not replace the answer for newer text.
    if (run === this.#search && !this.isDestroying) this.matches = found
  }

  onKeydown = (event: KeyboardEvent) => {
    const list = this.showList ? this.suggestions : []
    switch (event.key) {
      case 'Enter': {
        if (event.isComposing) return
        // Enter adds a chip. It must not send the form.
        event.preventDefault()
        const picked = list[this.active]
        if (picked) this.pick(picked.match)
        else this.#add(split(this.text))
        return
      }
      case 'ArrowDown':
      case 'ArrowUp':
        if (!list.length) return
        event.preventDefault()
        this.active =
          event.key === 'ArrowDown'
            ? (this.active + 1) % list.length
            : (this.active <= 0 ? list.length : this.active) - 1
        return
      case 'Escape':
        this.open = false
        return
      case 'Backspace':
        if (this.text === '' && this.value.length) this.args.onChange(this.value.slice(0, -1))
    }
  }

  /** A paste of many ids adds them all. A paste of one id goes in the input as text. */
  onPaste = (event: ClipboardEvent) => {
    const text = event.clipboardData?.getData('text') ?? ''
    if (!/[\n,]/.test(text)) return
    event.preventDefault()
    this.#add(split(text))
  }

  close = () => (this.open = false)
  /** A press on the list must not take the focus from the input, or the list closes. */
  keepFocus = (event: Event) => event.preventDefault()

  <template>
    <div class="bd-tokens-field" ...attributes>
      <div class="bd-tokens" data-disabled={{if @disabled "true"}} data-invalid={{if @invalid "true"}}>
        {{#each this.tokens key="key" as |t|}}
          <span class="bd-token" data-test-token={{t.key}}>
            {{#if t.type}}<span class="bd-token-type">{{t.type}}</span>{{/if}}
            <span class="bd-mono">{{t.id}}</span>
            {{#if t.name}}<span class="bd-muted">{{t.name}}</span>{{/if}}
            {{#unless @disabled}}
              <button type="button" class="bd-token-remove" aria-label="Remove {{t.key}}" {{on "click" (fn this.remove t.key)}}>×</button>
            {{/unless}}
          </span>
        {{/each}}
        <input
          id={{@id}}
          class="bd-tokens-input bd-mono"
          type="text"
          autocomplete="off"
          spellcheck="false"
          role={{if @lookup "combobox"}}
          aria-autocomplete={{if @lookup "list"}}
          aria-expanded={{if @lookup (if this.showList "true" "false")}}
          aria-controls={{if this.hasOptions this.listId}}
          aria-activedescendant={{this.activeId}}
          aria-describedby={{@describedBy}}
          aria-invalid={{if @invalid "true"}}
          placeholder={{@placeholder}}
          disabled={{@disabled}}
          value={{this.text}}
          {{on "input" this.onInput}}
          {{on "keydown" this.onKeydown}}
          {{on "paste" this.onPaste}}
          {{on "blur" this.close}}
        />
      </div>
      {{#if this.showList}}
        {{! The pointer adds an actor with a click. The keyboard uses the arrow keys and Enter in the input. }}
        <div class="bd-suggestions" data-test-suggestions {{on "mousedown" this.keepFocus}}>
          {{#if this.suggestions.length}}
          <div id={{this.listId}} role="listbox" aria-label="Actors that match">
            {{#each this.suggestions as |s i|}}
              <div
                id={{optionId this.listId i}}
                class="bd-suggestion"
                role="option"
                aria-selected={{if (eq i this.active) "true" "false"}}
                data-test-suggestion={{s.match.id}}
                {{on "click" (fn this.pick s.match)}}
              >
                {{#if s.type}}<span class="bd-token-type">{{s.type}}</span>{{/if}}
                <span class="bd-mono">{{s.id}}</span>
                <span class="bd-suggestion-name">{{s.match.name}}</span>
                <span class="bd-suggestion-note">{{s.match.note}}</span>
              </div>
            {{/each}}
          </div>
          {{/if}}
          <p class="bd-suggestions-foot" data-test-add-as-typed>
            Press Enter to add <span class="bd-mono">{{this.text}}</span> as typed. Paste a list to add many at one time.
          </p>
        </div>
      {{/if}}
    </div>
  </template>
}
