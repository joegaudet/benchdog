import type { PlayContext } from '@jig-ts/harnessed'

import ReplayInspector from 'benchdog-dashboard/components/replay-inspector'
import { heroReplayEvents } from 'benchdog-dashboard/demo-replay'
import { ReplayClock } from 'benchdog-dashboard/replay-clock'
import { ReplayIndex } from 'benchdog-dashboard/replay-index'
import { ReplayInspectorHarness } from '../harnesses/observe.ts'

const clock = new ReplayClock(new ReplayIndex(heroReplayEvents()))
clock.time = 56_400
const state = { tab: 'activity', row: '' }
const select = (target: { tab?: string; rowId?: string }) => {
  if (target.tab) state.tab = target.tab
}

// FR-6 to FR-11: the tabs with counts, the Activity rows at the playhead, the console levels.
export const story = {
  name: 'Observe/Replay inspector',
  parameters: { order: 10 },
  harness: ReplayInspectorHarness,
  play: async ({ env }: PlayContext<ReplayInspectorHarness>) => {
    const inspector = new ReplayInspectorHarness(env)
    await inspector.tabs().should.eql(['Activity 21', 'Console 5', 'Network 6', 'Errors 1', 'Elements', 'Info'])
    await inspector.openTab().should.equal('Activity')
  },
}

export const template = <template>
  <div style="width: 34rem">
    <ReplayInspector @clock={{clock}} @replayId="replay-checkout" @meta={{null}} @tab={{state.tab}} @row={{state.row}} @onSelect={{select}} />
  </div>
</template>
