import type { TOC } from '@ember/component/template-only'

import ReplayPlayer from '../components/replay-player.gts'

const ReplayPage: TOC<{ Args: { model: { replayId: string; chunks: number; events: unknown[] } } }> = <template>
  <div class="bd-page-header">
    <div>
      <h1>Replay</h1>
      <p class="bd-subtitle bd-mono">{{@model.replayId}}</p>
    </div>
  </div>
  <ReplayPlayer @events={{@model.events}} />
</template>

export default ReplayPage
