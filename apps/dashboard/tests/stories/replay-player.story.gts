import type { PlayContext } from '@jig-ts/harnessed'

import ReplayPlayer from 'benchdog-dashboard/components/replay-player'
import { heroReplayEvents } from 'benchdog-dashboard/demo-replay'
import { ReplayPlayerHarness } from '../harnesses/observe.ts'

const events = heroReplayEvents()

// FR-1: a viewport of 1440 × 900 in a player 1024 px wide shows at 71%, with no scroll.
export const story = {
  name: 'Observe/Replay player',
  parameters: { order: 9 },
  harness: ReplayPlayerHarness,
  play: async ({ env }: PlayContext<ReplayPlayerHarness>) => {
    const player = new ReplayPlayerHarness(env)
    await player.ready().should.be.true()
    await player.url().should.equal('https://shop.example/checkout')
    await player.scale().should.equal('1440 × 900 · 71%')
    await player.time().should.equal('00:00.0 / 01:42.0')
    await player.page().textOf('place-order').should.equal('Place order')
    await player.markers('error').should.eql(['00:56.4 · CardError: Your card was declined.'])
    // FR-4: the cursor of the user, and "Mouse trail" off at first.
    await player.cursor().should.equal('styled')
    await player.mouseTrail().should.be.false()
    await player.toggle()
    await player.button().should.equal('Pause')
    await player.toggle()
  },
}

export const template = <template>
  <div style="width: 1024px; max-width: none">
    <ReplayPlayer @events={{events}} />
  </div>
</template>
