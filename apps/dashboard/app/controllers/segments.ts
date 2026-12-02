import Controller from '@ember/controller'
import { tracked } from '@glimmer/tracking'

/** `?new=list` opens the form for a new actor list. The Audience page links to it. */
export default class SegmentsController extends Controller {
  queryParams = ['new']
  @tracked new: string | null = null
}
