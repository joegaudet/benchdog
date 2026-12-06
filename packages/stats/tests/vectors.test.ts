import '@harnessed-ts/should/register'

import { readFileSync } from 'node:fs'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { describe, it } from 'vitest'

import { cuped, msprt, srm } from '../src/index.js'

const read = <T>(name: string): T =>
  JSON.parse(
    readFileSync(new URL(`../../../spec/vectors/stats/${name}`, import.meta.url), 'utf8'),
  ) as T

/** Each number of `actual` that is not within 1e-9 (relative) of `expected`, by path. */
function far(actual: unknown, expected: unknown, path = ''): string[] {
  if (typeof expected === 'number') {
    const ok =
      typeof actual === 'number' &&
      Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected))
    return ok ? [] : [`${path || '/'}: ${String(actual)} is not ${expected}`]
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) return [`${path}: length`]
    return expected.flatMap((e, i) => far(actual[i], e, `${path}/${i}`))
  }
  if (expected && typeof expected === 'object') {
    return Object.entries(expected).flatMap(([k, e]) =>
      far((actual as Record<string, unknown>)?.[k], e, `${path}/${k}`),
    )
  }
  return actual === expected ? [] : [`${path}: ${String(actual)}`]
}

/** The statistics, as a harness: each method gives the numbers that differ from the vector. */
class StatsHarness extends ComponentHarness {
  static create(): StatsHarness {
    return new StatsHarness({ driver: 'none' })
  }

  async msprtDiff(c: {
    control: number[]
    treatment: number[]
    tau2: number
    alpha: number
    expect: unknown
  }) {
    return far(msprt(c.control, c.treatment, { tau2: c.tau2, alpha: c.alpha }), c.expect)
  }

  async cupedDiff(c: { units: { y: number; x: number }[]; expect: unknown }) {
    return far(cuped(c.units), c.expect)
  }

  async srmDiff(c: { counts: number[]; weights: number[]; expect: unknown }) {
    return far(srm(c.counts, c.weights), c.expect)
  }
}
Harness({ host: testId('benchdog-stats') as Selector })(
  StatsHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

const stats = StatsHarness.create()
type Cases<T> = { cases: (T & { name: string })[] }

describe('spec/vectors/stats/msprt.json', () => {
  for (const c of read<Cases<Parameters<StatsHarness['msprtDiff']>[0]>>('msprt.json').cases) {
    it(c.name, async () => {
      await stats.msprtDiff(c).should.eql([])
    })
  }
})

describe('spec/vectors/stats/cuped.json', () => {
  for (const c of read<Cases<Parameters<StatsHarness['cupedDiff']>[0]>>('cuped.json').cases) {
    it(c.name, async () => {
      await stats.cupedDiff(c).should.eql([])
    })
  }
})

describe('spec/vectors/stats/srm.json', () => {
  for (const c of read<Cases<Parameters<StatsHarness['srmDiff']>[0]>>('srm.json').cases) {
    it(c.name, async () => {
      await stats.srmDiff(c).should.eql([])
    })
  }
})
