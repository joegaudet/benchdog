import Controller from '@ember/controller'
import { tracked } from '@glimmer/tracking'

/**
 * The query parameters of the Replays page (FR-14): `q` (text in the person, the URL or the
 * replay id), `signal` (`error`, `failed`, `rage` or `dead`), `days` (1, 7 or 30) and `min` (the
 * minimum duration in ms).
 */
export default class ReplaysController extends Controller {
  queryParams = ['q', 'signal', 'days', 'min']
  @tracked q = ''
  @tracked signal = ''
  @tracked days = '7'
  @tracked min = ''
}
