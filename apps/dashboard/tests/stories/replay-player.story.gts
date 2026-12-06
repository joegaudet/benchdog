import type { PlayContext } from '@jig-ts/harnessed'

import ReplayPlayer from 'benchdog-dashboard/components/replay-player'
import { ReplayPlayerHarness } from '../harnesses/observe.ts'
import { replayEvents } from '../replay-events.ts'

const events = replayEvents()

export const story = {
  name: 'Observe/Replay player',
  parameters: { order: 9 },
  harness: ReplayPlayerHarness,
  play: async ({ env }: PlayContext<ReplayPlayerHarness>) => {
    const player = new ReplayPlayerHarness(env)
    await player.ready().should.be.true()
    await player.meta().should.equal('3 events · 3.2 s')
    await player.page().textOf('price').should.equal('$42.00')
    await player.page().hasText('*** ******').should.be.true()
    await player.toggle()
    await player.button().should.equal('Pause')
  },
}

export const template = <template><ReplayPlayer @events={{events}} /></template>
