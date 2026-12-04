import { settled } from '@ember/test-helpers'
import { ResizableHarness } from '@ember-joinery/test-support'
import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'

/**
 * The split view of the replay page (FR-17): a Joinery `<ResizablePanelGroup @name="replay-split">`
 * with the player, a handle and the inspector (and, with FR-18, the trace). It drives the group
 * with Joinery's `ResizableHarness` (`group`), and gives each reading as a method, for `should`.
 *
 *   const split = new ReplaySplitHarness()
 *   await split.pressOnHandle(0, 'ArrowLeft')
 *   await split.panelIds().should.eql(['player', 'inspector'])
 */
export class ReplaySplitHarness extends ComponentHarness {
  constructor(env: EnvConfig = ember()) {
    super(env)
  }

  /** Joinery's harness of the group. It looks in the element around the group. */
  get group(): ResizableHarness {
    const group = document.querySelector(
      '[data-test-jn="resizable"][data-test-jn-name="replay-split"]',
    )
    return new ResizableHarness({
      name: 'replay-split',
      within: group?.parentElement ?? document.body,
    })
  }

  /** `horizontal` (side by side) or `vertical` (stacked, on a phone). */
  async orientation(): Promise<string> {
    return this.group.orientation
  }

  /** The `@id` of each panel, in order. */
  async panelIds(): Promise<string[]> {
    return this.group.panels.map(p => p.getAttribute('data-test-jn-value') ?? p.id)
  }

  /** The size of each panel in percent, as rendered, rounded. */
  async sizes(): Promise<number[]> {
    return this.group.sizes.map(Math.round)
  }

  /** The size of one panel in percent, as rendered, rounded. */
  async size(index: number): Promise<number> {
    await settled()
    return Math.round(this.group.sizes[index] ?? 0)
  }

  /** The accessible name of each handle. */
  async handleLabels(): Promise<string[]> {
    return this.group.handles.map(h => h.getAttribute('aria-label') ?? '')
  }

  /** The height of each panel in pixels, rounded. */
  async panelHeights(): Promise<number[]> {
    return this.group.panels.map(p => Math.round(p.getBoundingClientRect().height))
  }

  /**
   * `true` when the group fills the main area down to its bottom (the page does not scroll), to
   * 2 pixels.
   */
  async fillsMain(): Promise<boolean> {
    const main = document.querySelector<HTMLElement>('[data-jn-app-shell-main]')
    if (!main) return false
    const group = this.group.element.getBoundingClientRect()
    const box = main.getBoundingClientRect()
    const padding = parseFloat(getComputedStyle(main).paddingBottom) || 0
    return (
      main.scrollHeight <= main.clientHeight + 1 &&
      Math.abs(box.bottom - padding - group.bottom) <= 24
    )
  }

  /** Focuses a handle and presses a key on it (the window splitter keys). */
  async pressOnHandle(index: number, key: string): Promise<void> {
    await this.group.press(index, key)
    await settled()
  }
}
// The group is the Joinery resizable named "replay-split".
Harness({ host: testId('jn-name') })(ReplaySplitHarness, undefined as never)
