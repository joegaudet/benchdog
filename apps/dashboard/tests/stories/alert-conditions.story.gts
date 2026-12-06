import { tracked } from '@glimmer/tracking'
import type { PlayContext } from '@jig-ts/harnessed'

import AlertConditionsControl from 'benchdog-dashboard/components/alert-conditions-control'
import { ConditionRow } from 'benchdog-dashboard/observe'
import { AlertConditionsHarness } from '../harnesses/observe.ts'

class State {
  @tracked rows = [new ConditionRow('issue.new')]
  change = (rows: ConditionRow[]) => {
    this.rows = rows
  }
}
const state = new State()

export const story = {
  name: 'Observe/Alert conditions',
  parameters: { order: 10 },
  harness: AlertConditionsHarness,
  play: async ({ env }: PlayContext<AlertConditionsHarness>) => {
    const rows = new AlertConditionsHarness(env)
    await rows.conditions().should.eql(['issue.new - -'])
    await rows.add()
    await rows.set(2, { kind: 'latency', span: 'POST /checkout', threshold: '800' })
    await rows.add()
    await rows.set(3, { kind: 'vital', vital: 'INP', threshold: '200' })
    await rows
      .conditions()
      .should.eql(['issue.new - -', 'latency POST /checkout 800', 'vital INP 200'])
    await rows.remove(1)
    await rows.conditions().should.eql(['latency POST /checkout 800', 'vital INP 200'])
  },
}

export const template = <template>
  <AlertConditionsControl @id="conditions" @value={{state.rows}} @onChange={{state.change}} />
</template>
