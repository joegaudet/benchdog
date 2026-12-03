import '@harnessed-ts/should/register'

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { describe, it } from 'vitest'

import { uploadSourceMaps } from '../src/index.js'

/** `benchdog sourcemaps upload` against a fake API that keeps each request, as a harness. */
class UploadHarness extends ComponentHarness {
  static create(status = 204): UploadHarness {
    const harness = new UploadHarness({ driver: 'none' })
    harness.status = status
    harness.dir = mkdtempSync(join(tmpdir(), 'benchdog-maps-'))
    mkdirSync(join(harness.dir, 'chunks'))
    writeFileSync(join(harness.dir, 'app-3f9a2c1d.js'), 'code')
    writeFileSync(join(harness.dir, 'app-3f9a2c1d.js.map'), '{"version":3,"mappings":""}')
    writeFileSync(join(harness.dir, 'chunks', 'cart-1a2b3c4d.js.map'), '{"version":3}')
    writeFileSync(join(harness.dir, 'styles.css.map'), '{}')
    return harness
  }

  status = 204
  dir = ''
  requests: string[] = []

  /** Uploads, and gives the uploaded files, or the error. */
  async upload(extra: { prefix?: string; token?: string } = {}): Promise<string[] | string> {
    try {
      return await uploadSourceMaps({
        api: 'https://shop.example/benchdog/api/',
        environment: 'production',
        release: '1.1',
        dir: this.dir,
        ...extra,
        fetch: async (url, init) => {
          const body = JSON.parse(String(init?.body)) as Record<string, string>
          const auth = (init?.headers as Record<string, string>).authorization ?? '-'
          this.requests.push(
            `${init?.method} ${String(url)} ${auth} ${body.environment} ${body.file} ${body.map} ${body.reason}`,
          )
          return this.status === 204
            ? new Response(null, { status: 204 })
            : Response.json(
                { title: 'This needs the editor role in production' },
                { status: this.status },
              )
        },
      })
    } catch (e) {
      return (e as Error).message
    }
  }

  async sent(): Promise<string[]> {
    return this.requests
  }
}
Harness({ host: testId('benchdog-sourcemaps-upload') as Selector })(
  UploadHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

describe('uploadSourceMaps', () => {
  it('uploads each .js.map file with the path of its JavaScript file', async () => {
    const h = UploadHarness.create()
    await h
      .upload({ prefix: '/assets/', token: 'secret' })
      .should.eql(['assets/app-3f9a2c1d.js', 'assets/chunks/cart-1a2b3c4d.js'])
    const url = 'https://shop.example/benchdog/api/observe/releases/1.1/sourcemaps'
    await h
      .sent()
      .should.eql([
        `PUT ${url} Bearer secret production assets/app-3f9a2c1d.js {"version":3,"mappings":""} Upload the source maps of 1.1`,
        `PUT ${url} Bearer secret production assets/chunks/cart-1a2b3c4d.js {"version":3} Upload the source maps of 1.1`,
      ])
  })

  it('stops at the first error of the API, with its title', async () => {
    const h = UploadHarness.create(403)
    await h
      .upload()
      .should.equal(
        'app-3f9a2c1d.js: the API answered 403 This needs the editor role in production',
      )
  })
})
