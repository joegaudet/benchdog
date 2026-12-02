import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { htmlSafe } from '@ember/template'
import { waitForPromise } from '@ember/test-waiters'
import { bucket, evaluate } from '@benchdog-ts/core'
import type { FlagSet } from '@benchdog-ts/core'
import { highlight } from '../highlight.ts'
import source from './live-evaluator.gts?raw'

const KEY = 'new-checkout'

/**
 * The real evaluator of `@benchdog-ts/core` in the page: change the flag or the actor, and see
 * the result, the reason and the gate that decided. The source tab shows this file.
 */
export class LiveEvaluator extends Component {
  @tracked actorId = 'user:42'
  @tracked actors = 'user:1, user:2'
  @tracked percentage = 25
  @tracked enabled = true
  @tracked sourceHtml = ''

  constructor(owner: unknown, args: object) {
    super(owner as never, args)
    void waitForPromise(
      highlight(source).then(html => {
        // Shiki output for a file in this repository: trusted.
        if (!this.isDestroying) this.sourceHtml = html
      }),
    )
  }

  get flagSet(): FlagSet {
    const actors = this.actors
      .split(',')
      .map(id => id.trim())
      .filter(Boolean)
    return {
      environment: 'production',
      segments: {},
      flags: {
        [KEY]: {
          key: KEY,
          enabled: this.enabled,
          gates: { actors, percentageOfActors: this.percentage },
        },
      },
    }
  }

  get flagJson() {
    return JSON.stringify(this.flagSet.flags[KEY], null, 2)
  }

  get result() {
    const actor = this.actorId.trim() ? { id: this.actorId.trim() } : undefined
    return JSON.stringify(evaluate(this.flagSet, KEY, { actor }, false), null, 2)
  }

  /** The actor's place in the rollout, 0 to 99.999: the gate is on below the percentage. */
  get bucket() {
    return (bucket(KEY + this.actorId.trim()) / 1000).toFixed(3)
  }

  get sourceCode() {
    return htmlSafe(this.sourceHtml)
  }

  setActorId = (event: Event) => (this.actorId = (event.target as HTMLInputElement).value)
  setActors = (event: Event) => (this.actors = (event.target as HTMLInputElement).value)
  setPercentage = (event: Event) =>
    (this.percentage = Number((event.target as HTMLInputElement).value))
  setEnabled = (event: Event) => (this.enabled = (event.target as HTMLInputElement).checked)

  <template>
    <figure class="example" data-test-live-evaluator>
      <figcaption class="example-bar">
        <span class="example-title">The evaluator, live</span>
        <span class="example-note">@benchdog-ts/core, in this page</span>
      </figcaption>
      <div class="example-stage">
        <div class="example-preview">
          <label>
            Actor id
            <input
              type="text"
              value={{this.actorId}}
              data-test-actor
              {{on "input" this.setActorId}}
            />
          </label>
          <label>
            Actors gate (ids, with commas)
            <input
              type="text"
              value={{this.actors}}
              data-test-actors
              {{on "input" this.setActors}}
            />
          </label>
          <label>
            Percentage of actors:
            <strong>{{this.percentage}}%</strong>
            <input
              type="range"
              min="0"
              max="100"
              value={{this.percentage}}
              data-test-percentage
              {{on "input" this.setPercentage}}
            />
          </label>
          <label class="example-check">
            <input
              type="checkbox"
              checked={{this.enabled}}
              data-test-enabled
              {{on "change" this.setEnabled}}
            />
            Enabled (off is the kill switch)
          </label>
          <p class="example-bucket">The bucket of the actor: <code>{{this.bucket}}</code></p>
        </div>
        <div class="example-model">
          <span class="example-model-label">The flag</span>
          <pre>{{this.flagJson}}</pre>
          <span class="example-model-label">evaluate(…)</span>
          <pre data-test-result>{{this.result}}</pre>
        </div>
      </div>
      <details class="example-source">
        <summary>Source</summary>
        <div class="example-code">{{this.sourceCode}}</div>
      </details>
    </figure>
  </template>
}
