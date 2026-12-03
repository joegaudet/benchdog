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

/** The bundle of `@benchdog-ts/rum` as an app gets it, as a harness. */
class BundleHarness extends ComponentHarness {
  static create(): BundleHarness {
    return new BundleHarness({ driver: 'none' })
  }

  /** The gzip size in bytes of `createRum` and all that it imports, minified. */
  async gzipBytes(): Promise<number> {
    const result = await build({
      stdin: {
        contents: "export { createRum } from './src/index.ts'",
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
