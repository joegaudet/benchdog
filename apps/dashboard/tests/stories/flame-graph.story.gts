import type { PlayContext } from '@jig-ts/harnessed'
import { tracked } from '@glimmer/tracking'

import FlameGraph from 'benchdog-dashboard/components/flame-graph'
import { demoTraceSpans } from 'benchdog-dashboard/demo-trace'
import { TraceModel } from 'benchdog-dashboard/trace-model'
import { FlameGraphHarness } from '../harnesses/trace.ts'

const trace = new TraceModel(demoTraceSpans())

class State {
  @tracked selected = ''
  @tracked from = 0
  @tracked to = 0
  select = (id: string) => (this.selected = id)
  zoom = (from: number, to: number) => {
    this.from = from
    this.to = to
  }
}
const state = new State()

export const story = {
  name: 'Observe/Flame graph',
  parameters: { order: 11 },
  harness: FlameGraphHarness,
  play: async ({ env }: PlayContext<FlameGraphHarness>) => {
    const flame = new FlameGraphHarness(env)
    await flame.rowCount().should.equal(7)
    await flame.axis().should.equal('0 ms – 1.05 s')
  },
}

export const template = <template>
  <div style="max-width: 900px">
    <FlameGraph @trace={{trace}} @selected={{state.selected}} @onSelect={{state.select}} @from={{state.from}} @to={{state.to}} @onZoom={{state.zoom}} @dimmed={{null}} @critical={{true}} />
  </div>
</template>
