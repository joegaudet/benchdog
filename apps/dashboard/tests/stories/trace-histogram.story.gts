import type { PlayContext } from '@jig-ts/harnessed'

import TraceHistogram from 'benchdog-dashboard/components/trace-histogram'
import { TracesListHarness } from '../harnesses/trace.ts'

// Durations of 312 traces in ms: most near 400 ms, a long tail to 2.4 s.
const durations = Array.from({ length: 312 }, (_, i) => Math.round(120 + ((i * 7919) % 1000) ** 1.12 * 0.9))
const select = () => {}

export const story = {
  name: 'Observe/Trace histogram',
  parameters: { order: 16 },
  harness: TracesListHarness,
  play: async ({ env }: PlayContext<TracesListHarness>) => {
    const list = new TracesListHarness(env)
    await list.histogram().should.equal('312 traces · p50 380 ms · p95 1.2 s · p99 2.4 s')
  },
}

export const template = <template>
  <main style="max-width: 720px">
    <TraceHistogram @durations={{durations}} @count={{312}} @p50={{380}} @p95={{1200}} @p99={{2400}} @onSelect={{select}} />
  </main>
</template>
