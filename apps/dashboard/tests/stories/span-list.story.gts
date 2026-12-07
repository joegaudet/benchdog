import type { PlayContext } from '@jig-ts/harnessed'

import SpanList from 'benchdog-dashboard/components/span-list'
import { demoTraceSpans } from 'benchdog-dashboard/demo-trace'
import { TraceModel } from 'benchdog-dashboard/trace-model'
import { SpanListHarness } from '../harnesses/trace.ts'

const trace = new TraceModel(demoTraceSpans())
const select = () => undefined

export const story = {
  name: 'Observe/Span list',
  parameters: { order: 12 },
  harness: SpanListHarness,
  play: async ({ env }: PlayContext<SpanListHarness>) => {
    const list = new SpanListHarness(env)
    await list.rowCount().should.equal(15)
  },
}

export const template = <template>
  <section class="bd-card" style="max-width: 900px"><SpanList @trace={{trace}} @onSelect={{select}} /></section>
</template>
