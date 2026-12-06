import { readFileSync } from 'node:fs'

import { expect, it } from 'vitest'

import { AUTHZ_SPEC_VERSION } from '../src/index.js'

it('AUTHZ_SPEC_VERSION is the version in spec/AUTHZ_VERSION', () => {
  const file = new URL('../../../spec/AUTHZ_VERSION', import.meta.url)
  expect(AUTHZ_SPEC_VERSION).toBe(readFileSync(file, 'utf8').trim())
})
