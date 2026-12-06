import type { PlayContext } from '@jig-ts/harnessed'

import ReplayInspector from 'benchdog-dashboard/components/replay-inspector'
import ReplayPlayer from 'benchdog-dashboard/components/replay-player'
import { heroReplayEvents } from 'benchdog-dashboard/demo-replay'
import { ReplayClock } from 'benchdog-dashboard/replay-clock'
import { ReplayIndex } from 'benchdog-dashboard/replay-index'
import { ReplayInspectorHarness } from '../harnesses/observe.ts'

const events = heroReplayEvents()
const clock = new ReplayClock(new ReplayIndex(events))
clock.time = 58_200
const select = () => undefined

// FR-10: the DOM tree of the replayed page at the playhead, with the selected element.
export const story = {
  name: 'Observe/Replay elements',
  parameters: { order: 12 },
  harness: ReplayInspectorHarness,
  play: async ({ env }: PlayContext<ReplayInspectorHarness>) => {
    const inspector = new ReplayInspectorHarness(env)
    await inspector.treeNodes().should.include('<main>')
    await inspector.selectNode('<main>')
    await inspector.treeNodes().should.include('<button type="button" data-test-place-order>Place order')
  },
}

export const template = <template>
  <div style="display: grid; grid-template-columns: 1fr 30rem; gap: 0.75rem; width: 72rem">
    <ReplayPlayer @events={{events}} @clock={{clock}} />
    <ReplayInspector @clock={{clock}} @replayId="replay-checkout" @meta={{null}} @tab="elements" @row="" @onSelect={{select}} />
  </div>
</template>
