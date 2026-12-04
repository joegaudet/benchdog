import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { describe, it } from 'vitest'

import { analyzeMetric, sampleRatio } from '../src/index.js'
import type { Unit } from '../src/index.js'

const units = (variant: string, values: number[], pre: number[] = values.map(() => 0)): Unit[] =>
  values.map((value, i) => ({ variant, value, pre: pre[i]! }))

const control = units('control', [10, 12, 11, 9, 10, 12, 11, 10, 9, 11])
const better = units('blue', [14, 15, 13, 16, 14, 15, 13, 14, 16, 15])
const worse = units('blue', [5, 6, 4, 5, 6, 5, 4, 6, 5, 5])

/** The analysis, as a harness: each comparison as a short text. */
class AnalysisHarness extends ComponentHarness {
  static create(): AnalysisHarness {
    return new AnalysisHarness({ driver: 'none' })
  }

  /** Each comparison as `<variant> n=<c>/<t> <significant|not significant|not ready> <harmful?>`. */
  async compare(all: Unit[], direction: 'increase' | 'decrease' = 'increase'): Promise<string[]> {
    return analyzeMetric({
      control: 'control',
      treatments: ['blue'],
      units: all,
      tau2: 1,
      alpha: 0.05,
      direction,
    }).map(
      c =>
        `${c.variant} n=${c.control.n}/${c.treatment.n} ${
          !c.ready ? 'not ready' : c.significant ? 'significant' : 'not significant'
        }${c.harmful ? ' harmful' : ''}`,
    )
  }

  /** The effect of the first comparison, rounded to 2 places. */
  async effect(all: Unit[]): Promise<number> {
    const [c] = analyzeMetric({
      control: 'control',
      treatments: ['blue'],
      units: all,
      tau2: 1,
      alpha: 0.05,
      direction: 'increase',
    })
    return Math.round((c?.effect ?? NaN) * 100) / 100
  }

  async ratio(counts: Record<string, number>, weights?: Record<string, number>) {
    const r = sampleRatio(counts, weights)
    return { mismatch: r.mismatch, p: Math.round(r.p * 1000) / 1000 }
  }
}
Harness({ host: testId('benchdog-analysis') as Selector })(
  AnalysisHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

const analysis = AnalysisHarness.create()

describe('analyzeMetric', () => {
  it('finds a clear effect in the good direction', async () => {
    await analysis.compare([...control, ...better]).should.eql(['blue n=10/10 significant'])
    await analysis.effect([...control, ...better]).should.equal(4)
  })

  it('marks a significant effect in the bad direction as harmful', async () => {
    await analysis.compare([...control, ...worse]).should.eql(['blue n=10/10 significant harmful'])
    await analysis
      .compare([...control, ...better], 'decrease')
      .should.eql(['blue n=10/10 significant harmful'])
  })

  it('is not ready with less than 2 units in an arm', async () => {
    await analysis
      .compare([...control, ...units('blue', [3])])
      .should.eql(['blue n=10/1 not ready'])
  })

  it('uses CUPED: a covariate that explains the noise gives the same effect', async () => {
    const pre = [0, 2, 1, -1, 0, 2, 1, 0, -1, 1]
    const noisy = units('control', [10, 12, 11, 9, 10, 12, 11, 10, 9, 11], pre)
    const noisyBlue = units('blue', [11, 13, 12, 10, 11, 13, 12, 11, 10, 12], pre)
    await analysis.compare([...noisy, ...noisyBlue]).should.eql(['blue n=10/10 significant'])
    await analysis.effect([...noisy, ...noisyBlue]).should.equal(1)
  })
})

describe('sampleRatio', () => {
  it('finds a mismatch against the planned weights', async () => {
    await analysis.ratio({ control: 5012, blue: 4988 }).should.eql({ mismatch: false, p: 0.81 })
    await analysis.ratio({ control: 5400, blue: 4600 }).should.eql({ mismatch: true, p: 0 })
    await analysis
      .ratio({ control: 2010, blue: 7990 }, { control: 20, blue: 80 })
      .should.eql({ mismatch: false, p: 0.803 })
  })
})
