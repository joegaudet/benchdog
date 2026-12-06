import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { waitForPromise } from '@ember/test-waiters'
import { Button } from '@ember-joinery/ember'
import { modifier } from 'ember-modifier'
import type { Replayer } from '@rrweb/replay'

/**
 * Plays a session replay with the `Replayer` of `@rrweb/replay`, in its own sandboxed iframe. rrweb loads only
 * when a replay page opens. The text and the inputs are masked: the page masked them before
 * the chunks left it.
 */
export default class ReplayPlayer extends Component<{
  Element: HTMLElement
  Args: { events: unknown[] }
}> {
  @tracked ready = false
  @tracked playing = false
  @tracked durationMs = 0
  replayer: Replayer | undefined

  mount = modifier((element: HTMLElement) => {
    let gone = false
    void waitForPromise(
      import('@rrweb/replay').then(async ({ Replayer: Player }) => {
        if (gone) return
        const replayer = new Player(this.args.events as ConstructorParameters<typeof Player>[0], {
          root: element,
          mouseTail: false,
          showWarning: false,
          useVirtualDom: false,
        })
        replayer.iframe.setAttribute('title', 'Replayed page')
        replayer.iframe.setAttribute('data-test-replay-frame', '')
        replayer.on('finish', () => (this.playing = false))
        this.replayer = replayer
        this.durationMs = replayer.getMetaData().totalTime
        // rrweb builds the first frame after a tick. A replay with no snapshot shows nothing.
        await new Promise<void>(resolve => {
          replayer.on('fullsnapshot-rebuilded', () => resolve())
          setTimeout(resolve, 2000)
          replayer.pause(0)
        })
        if (!gone) this.ready = true
      }),
    )
    return () => {
      gone = true
      this.replayer?.destroy()
      this.replayer = undefined
    }
  })

  get duration() {
    return `${(this.durationMs / 1000).toFixed(1)} s`
  }

  toggle = () => {
    if (!this.replayer) return
    if (this.playing) this.replayer.pause()
    else this.replayer.play(this.replayer.getCurrentTime() >= this.durationMs ? 0 : undefined)
    this.playing = !this.playing
  }

  <template>
    <section class="bd-card bd-card-padded bd-replay" role="region" aria-label="Replay player" ...attributes>
      <div class="bd-replay-controls">
        <Button @variant="outline" disabled={{if this.ready false true}} {{on "click" this.toggle}}>
          {{if this.playing "Pause" "Play"}}
        </Button>
        <span class="bd-muted" data-test-replay-meta>{{@events.length}} events · {{this.duration}}</span>
      </div>
      <div class="bd-replay-stage" data-test-replay-stage {{this.mount}}></div>
    </section>
  </template>
}
