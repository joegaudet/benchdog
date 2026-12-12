// @vitest-environment node
// esbuild needs the TextEncoder of Node, not the one of jsdom.
import '@harnessed-ts/should/register'

import { gzipSync } from 'node:zlib'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { build } from 'esbuild'
import { it } from 'vitest'

/**
 * The web SDK entry with the OpenTelemetry web SDK, its OTLP exporter and the API, gzip bytes,
 * measured on 2026-12-12 (sdk-trace-web 2.5.1, exporter-trace-otlp-http 0.212.0, api 1.9.0).
 * The size spike of ADR-0001 measured 19,190 bytes for the SDK and the exporter. The entry is not
 * in the 15 kB budget of the core. It can grow by 1 kB or less before a person looks at it.
 */
const WEB_SDK_BASE = 19_113
const WEB_SDK_GROWTH = 1024

/** The bundle of `@benchdog-ts/rum/web-sdk` as an app gets it, as a harness. */
class WebSdkBundleHarness extends ComponentHarness {
  static create(): WebSdkBundleHarness {
    return new WebSdkBundleHarness({ driver: 'none' })
  }

  private async bundle(contents: string): Promise<Uint8Array> {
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
    return result.outputFiles[0]!.contents
  }

  /** The gzip size in bytes of `startWebSdk` and all that it imports, minified. */
  async gzipBytes(): Promise<number> {
    const bundle = await this.bundle("export { startWebSdk } from './src/web-sdk.ts'")
    return gzipSync(bundle, { level: 9 }).length
  }

  /** `true` when the bundle of the main entry has code of the OpenTelemetry SDK or API. */
  async coreHasSdk(): Promise<boolean> {
    const bundle = await this.bundle("export * from './src/index.ts'")
    return /opentelemetry|TracerProvider|BatchSpanProcessor/i.test(new TextDecoder().decode(bundle))
  }
}
Harness({ host: testId('benchdog-rum-web-sdk-bundle') as Selector })(
  WebSdkBundleHarness as abstract new (
    env: EnvConfig,
    parentScope?: readonly Selector[],
  ) => unknown,
  undefined as never,
)

it('the web SDK entry, with the SDK and its exporter, is 20,137 bytes gzip or less', async () => {
  await WebSdkBundleHarness.create()
    .gzipBytes()
    .should.be.below(WEB_SDK_BASE + WEB_SDK_GROWTH + 1)
})

it('the main entry has no code of the OpenTelemetry SDK', async () => {
  await WebSdkBundleHarness.create().coreHasSdk().should.equal(false)
})
