import { service } from '@ember/service'
import { tracked } from '@glimmer/tracking'
import type RouterService from '@ember/routing/router-service'
import type { Flag, FlagUsage } from '@benchdog-ts/core'

import SelectionController from '../selection.ts'
import { FLAG_CHIPS, type FlagChip, inFlagChip } from '../summary.ts'

/**
 * The Flags page. The query parameters keep the text query (`q`), the chip (`chip`, FR-12 of the
 * console workspace PRD), the selected flag (`sel`) and the tab of the inspector (`tab`), so a
 * saved view of the sidebar is a link. The page filters the flags of the route in the browser.
 */
export default class IndexController extends SelectionController {
  @service declare router: RouterService
  declare model: { flags: Flag[]; usage: Record<string, FlagUsage> }

  queryParams = ['q', 'chip', 'sel', 'tab']
  @tracked q = ''
  @tracked chip = ''
  @tracked tab = 'overview'

  /** The chips of the board, each with its count of flags. */
  get chips() {
    const { flags, usage } = this.model
    return FLAG_CHIPS.map(chip => ({
      ...chip,
      count: flags.filter(flag => inFlagChip(chip.id, flag, usage[flag.key])).length,
    }))
  }

  /** The flags in the chip, with the text query in the key, a tag or the owner. */
  get flags(): Flag[] {
    const q = this.q.trim().toLowerCase()
    const chip = this.chip as FlagChip | ''
    const { usage } = this.model
    return this.model.flags.filter(
      f =>
        (!chip || inFlagChip(chip, f, usage[f.key])) &&
        (!q ||
          f.key.includes(q) ||
          (f.tags ?? []).some(t => t.includes(q)) ||
          (f.owner ?? '').toLowerCase().includes(q)),
    )
  }

  setQuery = (q: string) => {
    this.q = q
  }

  setChip = (chip: string) => {
    this.chip = chip
  }

  setTab = (tab: string) => {
    this.tab = tab
  }

  /** Opens the flag page of the selected flag. */
  open = () => {
    if (this.sel) void this.router.transitionTo('flag', this.sel)
  }
}
