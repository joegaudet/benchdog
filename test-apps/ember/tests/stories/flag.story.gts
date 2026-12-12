import { Flag } from '@benchdog-ts/ember'
import { BenchdogToolbar } from '@benchdog-ts/ember/toolbar'
import { ToolbarHarness } from '@benchdog-ts/ember/test-support'
import type { PlayContext } from '@jig-ts/harnessed'
import { withFlags } from 'test-app/tests/stories/support/benchdog'

export const story = {
  name: 'Benchdog/Flag',
  parameters: { order: 1 },
  setup: withFlags({ 'new-checkout': false }),
  // <Flag> has no element of its own. The toolbar switches the flag, and the story shows the result.
  harness: ToolbarHarness,
  play: async ({ harness, env }: PlayContext<ToolbarHarness>) => {
    // `harness` shows each action as a step. The checks use a harness of their own, because a
    // step gives back a plain promise with no `.should`.
    const toolbar = new ToolbarHarness(env)
    await harness.flag('new-checkout').toggle()
    await toolbar.flag('new-checkout').isOn().should.be.true()
  },
}

export const template = <template>
  <p>Switch <code>new-checkout</code> in the toolbar.</p>
  <Flag @key="new-checkout">
    <:default><p><strong>New checkout</strong>: the flag is on.</p></:default>
    <:off><p><strong>Old checkout</strong>: the flag is off.</p></:off>
  </Flag>
  <BenchdogToolbar />
</template>
