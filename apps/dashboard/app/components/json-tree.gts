import Component from '@glimmer/component'

/** The most levels that the tree opens: the depth limit of the console capture (NFR-2). */
const MAX_DEPTH = 4

interface Entry {
  key: string
  value: unknown
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object'

const entries = (v: unknown): Entry[] =>
  Array.isArray(v)
    ? v.map((value, i) => ({ key: String(i), value }))
    : isObject(v)
      ? Object.entries(v).map(([key, value]) => ({ key, value }))
      : []

const preview = (v: unknown) =>
  Array.isArray(v) ? `Array(${v.length})` : isObject(v) ? `{${Object.keys(v).length} keys}` : ''

/** The text of a value that is not an object: JSON for a string, so it shows its quotes. */
const leaf = (v: unknown) => (typeof v === 'string' ? JSON.stringify(v) : String(v))

/** A short text of a value at the last level: a preview of an object, or the value. */
const brief = (v: unknown) => (isObject(v) ? preview(v) : leaf(v))

const more = (depth: number) => depth + 1
const deeper = (depth: number) => depth + 1 < MAX_DEPTH

/**
 * A JSON value as a tree that opens to depth 4 (FR-7). Each key and value is text: Glimmer
 * escapes it, so a message from the page never becomes HTML.
 */
export default class JsonTree extends Component<{
  Args: { value: unknown; depth?: number; name?: string }
}> {
  get depth() {
    return this.args.depth ?? 0
  }

  get isObject() {
    return isObject(this.args.value)
  }

  <template>
    {{#if this.isObject}}
      <details class="bd-json" open data-test-json>
        <summary>{{#if @name}}<span class="bd-json-key">{{@name}}</span>: {{/if}}{{preview @value}}</summary>
        <ul>
          {{#each (entries @value) as |e|}}
            <li>
              {{#if (deeper this.depth)}}
                <JsonTree @value={{e.value}} @name={{e.key}} @depth={{more this.depth}} />
              {{else}}
                <span class="bd-json-key">{{e.key}}</span>: <span class="bd-json-leaf">{{brief e.value}}</span>
              {{/if}}
            </li>
          {{/each}}
        </ul>
      </details>
    {{else}}
      <div class="bd-json-row">{{#if @name}}<span class="bd-json-key">{{@name}}</span>: {{/if}}<span class="bd-json-leaf">{{leaf @value}}</span></div>
    {{/if}}
  </template>
}
