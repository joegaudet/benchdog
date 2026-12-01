import { readFileSync } from 'node:fs'

import { expect, it } from 'vitest'

import { SPEC_VERSION } from '../src/index.js'

it('SPEC_VERSION matches spec/VERSION', () => {
  const version = readFileSync(new URL('../../../spec/VERSION', import.meta.url), 'utf8').trim()
  expect(SPEC_VERSION).toBe(version)
})
