import { tracked } from '@glimmer/tracking'

import SelectionController from '../selection.ts'

/**
 * `sel` is the segment in the inspector. `?new=list` (the Audience page links to it) or
 * `?new=segment` opens the form for a new actor list or segment there.
 */
export default class SegmentsController extends SelectionController {
  queryParams = ['new', 'sel']
  @tracked new: string | null = null

  close = () => {
    this.sel = ''
    this.new = null
  }
}
