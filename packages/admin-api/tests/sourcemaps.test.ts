import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { describe, it } from 'vitest'

import { applySourceMaps, checkSourceMap } from '../src/sourcemaps.js'
import type { StackMap } from '../src/sourcemaps.js'

/**
 * A source map of `assets/app-3f9a2c1d.js`: column 101 of line 1 (1-based) is `renderCart` at
 * line 10, column 3 of `src/cart.ts`. `oGASEA` is the segment [100, 0, 9, 2, 0].
 */
const CART_MAP = JSON.stringify({
  version: 3,
  sources: ['src/cart.ts'],
  names: ['renderCart'],
  mappings: 'oGASEA',
})

/** The source map functions, as a harness. */
class SourceMapHarness extends ComponentHarness {
  static create(): SourceMapHarness {
    return new SourceMapHarness({ driver: 'none' })
  }

  async apply(stack: string, maps: StackMap[]): Promise<string[]> {
    return applySourceMaps(stack, maps).split('\n')
  }

  async check(map: string): Promise<string | null> {
    return checkSourceMap(map)
  }
}
Harness({ host: testId('benchdog-sourcemaps') as Selector })(
  SourceMapHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

const maps = [{ file: 'assets/app-3f9a2c1d.js', map: CART_MAP }]

describe('applySourceMaps', () => {
  const h = SourceMapHarness.create()

  it('maps a V8 frame to the original file, line, column and function name', async () => {
    await h
      .apply(
        [
          'TypeError: No user',
          '    at a (https://shop.example/assets/app-3f9a2c1d.js:1:101)',
          '    at https://shop.example/assets/vendor.js:1:5',
        ].join('\n'),
        maps,
      )
      .should.eql([
        'TypeError: No user',
        '    at renderCart (src/cart.ts:10:3)',
        '    at https://shop.example/assets/vendor.js:1:5',
      ])
  })

  it('maps a Firefox and Safari frame, with a query in the URL', async () => {
    await h
      .apply('a@https://shop.example/assets/app-3f9a2c1d.js?v=2:1:101', maps)
      .should.eql(['renderCart@src/cart.ts:10:3'])
  })

  it('keeps a frame that has no map, or no mapping at its position', async () => {
    await h
      .apply('    at b (https://shop.example/assets/app-3f9a2c1d.js:9:1)', maps)
      .should.eql(['    at b (https://shop.example/assets/app-3f9a2c1d.js:9:1)'])
    await h
      .apply('    at b (https://shop.example/assets/app-3f9a2c1d.js:1:101)', [])
      .should.eql(['    at b (https://shop.example/assets/app-3f9a2c1d.js:1:101)'])
  })
})

describe('checkSourceMap', () => {
  const h = SourceMapHarness.create()

  it('accepts a version 3 source map', async () => {
    await h.check(CART_MAP).should.equal(null)
  })

  it('tells what is wrong with a file that is not a source map', async () => {
    await h.check('not json').should.equal('The map is not JSON')
    await h
      .check('{"version":2,"mappings":""}')
      .should.equal('The map must be a version 3 source map with "mappings"')
  })
})
