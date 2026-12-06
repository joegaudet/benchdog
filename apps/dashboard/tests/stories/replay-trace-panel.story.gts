import type { PlayContext } from '@jig-ts/harnessed'

import ReplayTracePanel from 'benchdog-dashboard/components/replay-trace-panel'
import { heroReplayEvents } from 'benchdog-dashboard/demo-replay'
import { ReplayClock } from 'benchdog-dashboard/replay-clock'
import { ReplayIndex } from 'benchdog-dashboard/replay-index'
import { TracePanelHarness } from '../harnesses/observe.ts'

const clock = new ReplayClock(new ReplayIndex(heroReplayEvents()))

// FR-18: the trace panel beside the replay, before "Open trace" chooses a trace.
export const story = {
  name: 'Observe/Trace beside the replay',
  parameters: { order: 17 },
  harness: TracePanelHarness,
  play: async ({ env }: PlayContext<TracePanelHarness>) => {
    const panel = new TracePanelHarness(env)
    await panel.traceId().should.equal('')
    await panel.message().should.equal('No trace started before the playhead. Select a row with a trace to see it here.')
  },
}

export const template = <template>
  <div style="display: flex; flex-direction: column; width: 24rem; height: 320px">
    <ReplayTracePanel @clock={{clock}} />
  </div>
</template>
