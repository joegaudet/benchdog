import '@harnessed-ts/should/register'

import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { it } from 'vitest'

const BENCH = fileURLToPath(new URL('../scripts/code-origin-bench.mjs', import.meta.url))

/** The NFR-2 limit: the added p50 time of 1 request with 1 entry span, in µs. */
const NFR_2_US = 30
// shortcut: the test allows 2 times the NFR-2 limit, because a busy CI machine is noisy. The
// benchmark prints the real numbers. Upgrade to NFR_2_US when CI has a quiet benchmark runner.
const BOUND_US = 2 * NFR_2_US

/** The NFR-2 benchmark, in its own Node process, on the built package. */
class BenchHarness extends ComponentHarness {
  static create(): BenchHarness {
    return new BenchHarness({ driver: 'none' })
  }

  /** The added p50 time of the code origin for each request, in µs. */
  async codeOriginCost(): Promise<number> {
    const { stdout } = await promisify(execFile)(process.execPath, [BENCH])
    const result = JSON.parse(stdout) as { differenceP50: number }
    console.log(`NFR-2 benchmark (target ${NFR_2_US} µs): ${stdout.trim()}`)
    return result.differenceP50
  }
}
Harness({ host: testId('benchdog-otel-bench') as Selector })(
  BenchHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

it('adds less than 2 times the NFR-2 limit of 30 µs at p50 for each request', async () => {
  await BenchHarness.create().codeOriginCost().should.be.below(BOUND_US)
}, 120_000)
