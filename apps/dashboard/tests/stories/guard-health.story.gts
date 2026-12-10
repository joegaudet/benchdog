import type { PlayContext } from '@jig-ts/harnessed'

import GuardHealth from 'benchdog-dashboard/components/guard-health'
import type { GuardWithHealth } from 'benchdog-dashboard/services/api'
import { GuardHealthHarness } from '../harnesses/observe.ts'

const base = {
  flag: 'tracker.story-stick',
  control: 'off',
  maxIncrease: 0.2,
  minCount: 100,
  windowMinutes: 60,
}
const guards: GuardWithHealth[] = [
  {
    ...base,
    id: 'errors',
    metric: 'client.errors',
    action: 'halt',
    health: {
      state: 'breach',
      control: { variation: 'off', count: 400, mean: 0.05 },
      variations: [{ variation: 'on', count: 380, mean: 0.15, breach: true }],
    },
  },
  {
    ...base,
    id: 'render',
    metric: 'stick.render.ms',
    action: 'rollback',
    health: {
      state: 'ok',
      control: { variation: 'off', count: 400, mean: 120 },
      variations: [{ variation: 'on', count: 380, mean: 126.5, breach: false }],
    },
  },
  {
    ...base,
    id: 'sync',
    metric: 'sync.lag.ms',
    action: 'halt',
    health: { state: 'waiting', control: { variation: 'off', count: 12, mean: 40 }, variations: [] },
  },
]

export const story = {
  name: 'Release/Guard health',
  parameters: { order: 1 },
  harness: GuardHealthHarness,
  play: async ({ env }: PlayContext<GuardHealthHarness>) => {
    await new GuardHealthHarness(env)
      .guards()
      .should.eql([
        'errors tracker.story-stick client.errors Breach on 0.15 off 0.05 Halt',
        'render tracker.story-stick stick.render.ms OK on 126.5 off 120 Roll back',
        'sync tracker.story-stick sync.lag.ms Waiting No samples off 40 Halt',
      ])
  },
}

export const template = <template><GuardHealth @guards={{guards}} /></template>
