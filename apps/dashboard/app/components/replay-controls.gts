import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { Button, Switch } from '@ember-joinery/ember'

import Segmented from './segmented.gts'
import { SPEEDS } from '../replay-clock.ts'
import type { ReplayClock, Speed } from '../replay-clock.ts'

const SPEED_OPTIONS = SPEEDS.map(s => ({ value: String(s), label: `${s}×` }))

/** The keys of the player (FR-4), for the help dialog. */
export const PLAYER_KEYS: readonly { key: string; does: string }[] = [
  { key: 'Space or K', does: 'Play or pause' },
  { key: 'Left and Right', does: 'Back or forward 5 seconds' },
  { key: 'J and L', does: 'Back or forward 10 seconds' },
  { key: 'Home and End', does: 'The start and the end' },
  { key: 'Shift+. and Shift+,', does: 'The next and the previous speed' },
  { key: 'N', does: 'The next signal' },
  { key: 'F', does: 'Full screen' },
  { key: '?', does: 'This list' },
  { key: 'Up and Down (inspector)', does: 'The previous or the next row' },
  { key: 'Enter (inspector)', does: 'Go to the time of the row' },
]

/**
 * The controls of the player (FR-2): back 5 s, play or pause, forward 5 s, next signal, the
 * time, the speed, skip inactivity, the mouse trail, the keys and full screen.
 */
export default class ReplayControls extends Component<{
  Element: HTMLDivElement
  Args: {
    clock: ReplayClock
    ready: boolean
    onNextSignal: () => void
    onFullScreen: () => void
  }
}> {
  get speed() {
    return String(this.args.clock.speed)
  }

  setSpeed = (value: string) => this.args.clock.setSpeed(Number(value) as Speed)
  setSkip = (on: boolean) => this.args.clock.setSkip(on)
  setTrail = (on: boolean) => this.args.clock.setTrail(on)
  toggle = () => this.args.clock.toggle()
  back = () => this.args.clock.step(-5000)
  forward = () => this.args.clock.step(5000)

  openKeys = (event: Event) => {
    const dialog = (event.currentTarget as HTMLElement)
      .closest('[data-test-replay-controls]')
      ?.querySelector<HTMLDialogElement>('dialog')
    dialog?.showModal()
  }

  closeKeys = (event: Event) => (event.currentTarget as HTMLElement).closest('dialog')?.close()

  <template>
    <div class="bd-replay-buttons" data-test-replay-controls ...attributes>
      <button type="button" class="bd-icon-button" aria-label="Back 5 seconds" disabled={{if @ready false true}} {{on "click" this.back}}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 6 5 12l6 6M19 6l-6 6 6 6" /></svg>
      </button>
      <Button @variant="default" disabled={{if @ready false true}} data-test-play {{on "click" this.toggle}}>{{if @clock.playing "Pause" "Play"}}</Button>
      <button type="button" class="bd-icon-button" aria-label="Forward 5 seconds" disabled={{if @ready false true}} {{on "click" this.forward}}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m13 6 6 6-6 6M5 6l6 6-6 6" /></svg>
      </button>
      <button type="button" class="bd-icon-button" aria-label="Next signal: the next error, failed request or frustration signal" disabled={{if @ready false true}} data-test-next-signal {{on "click" @onNextSignal}}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5v14l9-7zM18 5v14" /></svg>
      </button>
      <span class="bd-replay-time bd-mono" data-test-replay-time>{{@clock.timeText}}</span>
      <span class="bd-spacer"></span>
      <Segmented class="bd-replay-speed" aria-label="Speed" @value={{this.speed}} @options={{SPEED_OPTIONS}} @onChange={{this.setSpeed}} />
      <label class="bd-replay-switch">
        <Switch @checked={{@clock.skip}} @onCheckedChange={{this.setSkip}} data-test-skip />
        Skip inactivity
      </label>
      <label class="bd-replay-switch">
        <Switch @checked={{@clock.trail}} @onCheckedChange={{this.setTrail}} data-test-mouse-trail />
        Mouse trail
      </label>
      <button type="button" class="bd-icon-button" aria-label="Keyboard keys" aria-haspopup="dialog" data-test-keys {{on "click" this.openKeys}}>?</button>
      <button type="button" class="bd-icon-button" aria-label="Full screen" {{on "click" @onFullScreen}}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
      </button>
      <dialog class="bd-dialog bd-replay-keys" aria-labelledby="bd-replay-keys-title" data-test-keys-dialog>
        <h2 id="bd-replay-keys-title">Keyboard keys</h2>
        <p class="bd-muted">The keys work when the focus is in the player or on the timeline, not in a text field.</p>
        <dl class="bd-kv">
          {{#each PLAYER_KEYS as |k|}}
            <dt><kbd>{{k.key}}</kbd></dt>
            <dd>{{k.does}}</dd>
          {{/each}}
        </dl>
        <Button @variant="outline" {{on "click" this.closeKeys}}>Close</Button>
      </dialog>
    </div>
  </template>
}

