// @vitest-environment node
// esbuild needs the TextEncoder of Node, not the one of jsdom.
import '@harnessed-ts/should/register'

import { gzipSync } from 'node:zlib'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { build } from 'esbuild'
import { it } from 'vitest'

/** The budget of the RUM core with its dependencies, minified and gzipped (decision 13). */
const BUDGET = 15 * 1024

/**
 * `createRum` before the OpenTelemetry bridge (ADR-0001), gzip bytes. It is 424 bytes more than
 * the base before the document trace and the code origin (7,681), which could add 600 bytes or
 * less (NFR-2 of the trace and code links PRD). The bridge can add 700 bytes or less.
 */
const BRIDGE_BASE = 8_105
const BRIDGE_GROWTH = 700

/**
 * The replay entry before the Replay Inspector (WI-2: rrweb and the masks, no capture), gzip
 * bytes on top of the RUM core. The capture of WI-3 can add 6 kB or less (NFR-2).
 */
const REPLAY_BASE = 23_518
const REPLAY_GROWTH = 6 * 1024

/** The bundle of `@benchdog-ts/rum` as an app gets it, as a harness. */
class BundleHarness extends ComponentHarness {
  static create(): BundleHarness {
    return new BundleHarness({ driver: 'none' })
  }

  /** The gzip size in bytes of `createRum` and all that it imports, minified. */
  async gzipBytes(contents = "export { createRum } from './src/index.ts'"): Promise<number> {
    const result = await build({
      stdin: {
        contents,
        resolveDir: new URL('..', import.meta.url).pathname,
        loader: 'ts',
      },
      bundle: true,
      minify: true,
      format: 'esm',
      platform: 'browser',
      target: 'es2022',
      write: false,
    })
    return gzipSync(result.outputFiles[0]!.contents, { level: 9 }).length
  }

  /**
   * The gzip bytes that the replay entry adds to the RUM core, with rrweb and the console plugin
   * (its dynamic imports are in the bundle). An app that records loads both.
   */
  async replayGzipBytes(): Promise<number> {
    const both = await this.gzipBytes(
      "export { createRum } from './src/index.ts'; export { startReplay } from './src/replay.ts'",
    )
    return both - (await this.gzipBytes())
  }
}
Harness({ host: testId('benchdog-rum-bundle') as Selector })(
  BundleHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

it('createRum is 15 kB gzip or less, with its dependencies', async () => {
  await BundleHarness.create()
    .gzipBytes()
    .should.be.below(BUDGET + 1)
})

it('the replay entry, with rrweb and the console plugin, grows by 6 kB gzip or less', async () => {
  await BundleHarness.create()
    .replayGzipBytes()
    .should.be.below(REPLAY_BASE + REPLAY_GROWTH + 1)
})

it('the OpenTelemetry bridge grows createRum by 700 bytes gzip or less', async () => {
  await BundleHarness.create()
    .gzipBytes()
    .should.be.below(BRIDGE_BASE + BRIDGE_GROWTH + 1)
})
