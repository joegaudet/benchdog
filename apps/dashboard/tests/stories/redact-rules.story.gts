import { tracked } from '@glimmer/tracking'
import type { PlayContext } from '@jig-ts/harnessed'

import RedactRulesControl from 'benchdog-dashboard/components/redact-rules-control'
import { RuleRow } from 'benchdog-dashboard/observe'
import { RedactRulesHarness } from '../harnesses/observe.ts'

class State {
  @tracked rows = [
    new RuleRow('secrets', 'keys', 'password, token', 'drop'),
    new RuleRow('people', 'detect', 'email, phone', 'hash'),
  ]
  change = (rows: RuleRow[]) => {
    this.rows = rows
  }
}
const state = new State()

export const story = {
  name: 'Observe/Redaction rules',
  parameters: { order: 1 },
  harness: RedactRulesHarness,
  play: async ({ harness, env }: PlayContext<RedactRulesHarness>) => {
    const rules = new RedactRulesHarness(env)
    await rules.rules().should.eql(['secrets keys password, token drop', 'people detect email, phone hash'])
    await harness.add()
    await harness.set(3, { id: 'orders', kind: 'pattern', value: '(?:ORD|INV)-', action: 'mask' })
    await rules.rules().should.eql([
      'secrets keys password, token drop',
      'people detect email, phone hash',
      'orders pattern (?:ORD|INV)- mask',
    ])
    await harness.remove(3)
    await rules.rules().should.eql(['secrets keys password, token drop', 'people detect email, phone hash'])
  },
}

export const template = <template>
  <RedactRulesControl @id="rules" @value={{state.rows}} @onChange={{state.change}} />
</template>
