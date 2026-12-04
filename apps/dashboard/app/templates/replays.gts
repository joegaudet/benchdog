import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'
import type { ReplaySummary } from '@benchdog-ts/core'

const time = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 19)}`
const who = (r: ReplaySummary) => r.userId || r.anonymousId || 'anonymous'

const ReplaysPage: TOC<{ Args: { model: { replays: ReplaySummary[] } } }> = <template>
  <div class="bd-page-header">
    <div>
      <h1>Replays</h1>
      <p class="bd-subtitle">The session replays of the last 7 days. A page records only with replay consent and a sample hit, and it masks all text and inputs except the unmask list.</p>
    </div>
  </div>
  {{#if @model.replays.length}}
    <section class="bd-card">
      <table class="bd-table" aria-label="Replays">
        <thead><tr><th scope="col">Replay</th><th scope="col">Person</th><th scope="col">Chunks</th><th scope="col">Start</th></tr></thead>
        <tbody>
          {{#each @model.replays as |r|}}
            <tr>
              <td><LinkTo @route="replay" @model={{r.replayId}} class="bd-mono">{{r.replayId}}</LinkTo></td>
              <td class="bd-mono">{{who r}}</td>
              <td>{{r.chunks}}</td>
              <td>{{time r.start}}</td>
            </tr>
          {{/each}}
        </tbody>
      </table>
    </section>
  {{else}}
    <p class="bd-muted" data-test-no-replays>No replays.</p>
  {{/if}}
</template>

export default ReplaysPage
