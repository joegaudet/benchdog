import { BenchdogToolbar } from '@benchdog-ts/ember/toolbar'
import { ToolbarHarness } from '@benchdog-ts/ember/test-support'
import type { PlayContext } from '@jig-ts/harnessed'
import { withFlags } from 'test-app/tests/stories/support/benchdog'

export const story = {
  name: 'Benchdog/Toolbar',
  parameters: { order: 2 },
  setup: withFlags({
    'new-checkout': true,
    'dark-mode': false,
    theme: 'ocean',
    'max-items': 20,
  }),
  harness: ToolbarHarness,
  play: async ({ harness, env }: PlayContext<ToolbarHarness>) => {
    // `harness` shows each action as a step. The checks use a harness of their own, because a
    // step gives back a plain promise with no `.should`.
    const toolbar = new ToolbarHarness(env)
    await toolbar.keys().should.eql(['dark-mode', 'max-items', 'new-checkout', 'theme'])
    await toolbar.flag('theme').value().should.equal('ocean')
    await harness.flag('dark-mode').toggle()
    await toolbar.flag('dark-mode').isOverridden().should.be.true()
    await harness.clearOverrides()
    await toolbar.canClearOverrides().should.be.false()
  },
}

export const template = <template><BenchdogToolbar /></template>
