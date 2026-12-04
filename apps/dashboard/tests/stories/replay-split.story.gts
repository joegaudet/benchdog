import type { PlayContext } from '@jig-ts/harnessed'

import ReplaySplit from 'benchdog-dashboard/components/replay-split'
import { ReplaySplitHarness } from '../harnesses/split.ts'

// FR-17: the split view of the replay page. With `@narrow` (a phone), the panels stack.
export const story = {
  name: 'Observe/Replay split view',
  parameters: { order: 16 },
  harness: ReplaySplitHarness,
  play: async ({ env }: PlayContext<ReplaySplitHarness>) => {
    const split = new ReplaySplitHarness(env)
    await split.orientation().should.equal('vertical')
    await split.panelIds().should.eql(['player', 'inspector'])
    await split.handleLabels().should.eql(['Resize the inspector'])
    await split.sizes().should.eql([45, 55])
  },
}

export const template = <template>
  <div style="display: flex; flex-direction: column; height: 480px">
    <ReplaySplit @narrow={{true}}>
      <:player><p style="margin: 1rem">The player</p></:player>
      <:inspector><p style="margin: 1rem">The inspector</p></:inspector>
    </ReplaySplit>
  </div>
</template>
