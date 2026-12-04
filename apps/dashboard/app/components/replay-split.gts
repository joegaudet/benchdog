import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import type Owner from '@ember/owner'
import { registerDestructor } from '@ember/destroyable'
import { ResizablePanelGroup } from '@ember-joinery/ember'

/** The width at which the panels stack: the phone width of the dashboard. */
const NARROW = '(max-width: 48rem)'

/** The first sizes in percent: the player, then the inspector (then the trace, FR-18). */
const DEFAULTS = {
  horizontal: { 2: [58, 42], 3: [44, 30, 26] },
  vertical: { 2: [45, 55], 3: [36, 32, 32] },
} as const

type Orientation = keyof typeof DEFAULTS

const KEY = 'benchdog.replay.split'

/** The browser storage, or `null` when it fails (a private window, blocked site data). */
const storage = (): Storage | null => {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

/** The storage key of the sizes: one for each orientation and each number of panels. */
const keyOf = (orientation: Orientation, count: 2 | 3) =>
  count === 2 ? `${KEY}.${orientation}` : `${KEY}.${orientation}.${count}`

/** The saved sizes of an orientation, or `null` when there are none or they are not valid. */
export function savedSizes(orientation: Orientation, count: 2 | 3): number[] | null {
  try {
    const value: unknown = JSON.parse(storage()?.getItem(keyOf(orientation, count)) ?? 'null')
    if (!Array.isArray(value) || value.length !== count) return null
    const sizes = value.map(Number)
    const total = sizes.reduce((sum, n) => sum + n, 0)
    return sizes.every(n => Number.isFinite(n) && n > 0) && Math.abs(total - 100) < 1 ? sizes : null
  } catch {
    return null
  }
}

/**
 * The split view of the replay page (FR-17): the player, a handle and the inspector, in one
 * Joinery `ResizablePanelGroup`. Both panels have the full height of the group. The handle moves
 * with a pointer and with the keys of the window splitter. The browser keeps the sizes. On a
 * phone (or with `@narrow`), the panels stack: the player on top.
 */
export default class ReplaySplit extends Component<{
  Element: HTMLElement
  Args: {
    /** Stack the panels. Default: when the window is a phone width. */
    narrow?: boolean
    /** Add the third panel, the trace beside the replay (FR-18). */
    trace?: boolean
  }
  Blocks: { player: []; inspector: []; trace: [] }
}> {
  @tracked private windowNarrow = false

  constructor(owner: Owner, args: ReplaySplit['args']) {
    super(owner, args)
    const query = globalThis.matchMedia?.(NARROW)
    if (!query) return
    this.windowNarrow = query.matches
    const change = () => (this.windowNarrow = query.matches)
    query.addEventListener('change', change)
    registerDestructor(this, () => query.removeEventListener('change', change))
  }

  get orientation(): Orientation {
    return (this.args.narrow ?? this.windowNarrow) ? 'vertical' : 'horizontal'
  }

  get count(): 2 | 3 {
    return this.args.trace ? 3 : 2
  }

  get sizes(): number[] {
    return savedSizes(this.orientation, this.count) ?? [...DEFAULTS[this.orientation][this.count]]
  }

  save = (sizes: number[]) => {
    if (sizes.length !== this.count) return
    try {
      storage()?.setItem(keyOf(this.orientation, this.count), JSON.stringify(sizes))
    } catch {
      // No storage: the sizes do not stay.
    }
  }

  <template>
    {{#let this.orientation as |orientation|}}
      <ResizablePanelGroup
        @orientation={{orientation}}
        @name="replay-split"
        @defaultLayout={{this.sizes}}
        @onLayoutChanged={{this.save}}
        class="bd-split"
        data-test-replay-split
        ...attributes
        as |g|
      >
        <g.Panel @id="player" @minSize="30%" class="bd-split-panel">{{yield to="player"}}</g.Panel>
        <g.Handle @withHandle={{true}} aria-label="Resize the inspector" />
        <g.Panel @id="inspector" @minSize="22%" class="bd-split-panel">{{yield to="inspector"}}</g.Panel>
        {{#if @trace}}
          <g.Handle @withHandle={{true}} aria-label="Resize the trace" />
          <g.Panel @id="trace" @minSize="18%" class="bd-split-panel">{{yield to="trace"}}</g.Panel>
        {{/if}}
      </ResizablePanelGroup>
    {{/let}}
  </template>
}
