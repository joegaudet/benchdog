import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { SPEC_VERSION } from '../src/index.js'

const specPath = fileURLToPath(new URL('../../../spec/SPEC.md', import.meta.url))

describe('SPEC_VERSION', () => {
  it('matches the version line in spec/SPEC.md', () => {
    const match = /^Spec version: (\S+)$/m.exec(readFileSync(specPath, 'utf8'))
    expect(match?.[1]).toBe(SPEC_VERSION)
  })
})
