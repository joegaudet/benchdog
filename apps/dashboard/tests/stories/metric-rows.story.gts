import { tracked } from '@glimmer/tracking'
import type { PlayContext } from '@jig-ts/harnessed'

import MetricRowsControl from 'benchdog-dashboard/components/metric-rows-control'
import { MetricRow } from 'benchdog-dashboard/observe'
import { MetricRowsHarness } from '../harnesses/observe.ts'

class State {
  @tracked rows = [
    new MetricRow({ id: 'checkout', event: 'checkout.completed', aggregate: 'conversion', windowDays: 7 }),
  ]
  change = (rows: MetricRow[]) => {
    this.rows = rows
  }
}
const state = new State()

export const story = {
  name: 'Observe/Metric builder',
  parameters: { order: 3 },
  harness: MetricRowsHarness,
  play: async ({ harness, env }: PlayContext<MetricRowsHarness>) => {
    const metrics = new MetricRowsHarness(env)
    await metrics.metrics().should.eql(['primary checkout checkout.completed conversion 7 increase'])
    await harness.addGuardrail()
    await harness.set(2, { id: 'errors', event: 'error.shown', aggregate: 'count', windowDays: '3' })
    await metrics
      .metrics()
      .should.eql([
        'primary checkout checkout.completed conversion 7 increase',
        'guardrail errors error.shown count 3 decrease',
      ])
    await harness.remove(2)
    await metrics.metrics().should.eql(['primary checkout checkout.completed conversion 7 increase'])
  },
}

export const template = <template>
  <MetricRowsControl @id="metrics" @value={{state.rows}} @onChange={{state.change}} />
</template>
