import type { PlayContext } from '@jig-ts/harnessed'

import ExperimentResults from 'benchdog-dashboard/components/experiment-results'
import type { ExperimentResults as Results } from 'benchdog-dashboard/services/api'
import { ExperimentResultsHarness } from '../harnesses/observe.ts'

const comparison = (control: number, treatment: number, extra: object) => ({
  variant: 'blue',
  control: { n: 1200, mean: control },
  treatment: { n: 1180, mean: treatment },
  ready: true,
  effect: treatment - control,
  interval: [treatment - control - 0.01, treatment - control + 0.01] as [number, number],
  p: 0.0004,
  significant: true,
  harmful: false,
  ...extra,
})

const results: Results = {
  key: 'blue-button',
  status: 'running',
  from: '2026-11-20T00:00:00.000Z',
  to: '2026-12-03T00:00:00.000Z',
  arms: { blue: 1180, control: 1200 },
  srm: { p: 0.68, mismatch: false },
  metrics: [
    { id: 'checkout', role: 'primary', comparisons: [comparison(0.12, 0.15, {})] },
    { id: 'errors', role: 'guardrail', comparisons: [comparison(0.02, 0.02, { significant: false, p: 0.9 })] },
  ],
}

export const story = {
  name: 'Observe/Experiment results',
  parameters: { order: 4 },
  harness: ExperimentResultsHarness,
  play: async ({ env }: PlayContext<ExperimentResultsHarness>) => {
    const view = new ExperimentResultsHarness(env)
    await view.units().should.equal('Units: blue: 1180, control: 1200')
    await view.hasMismatch().should.be.false()
    await view
      .rows()
      .should.eql([
        'Primary checkout blue 0.12 0.15 0.03 0.02 to 0.04 < 0.001 Better',
        'Guardrail errors blue 0.02 0.02 0.00 -0.01 to 0.01 0.900 No clear effect',
      ])
  },
}

export const template = <template><ExperimentResults @results={{results}} /></template>
