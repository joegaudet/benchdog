import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { expect, it } from 'vitest'

it('src/validators.js matches spec/schema', () => {
  const script = fileURLToPath(new URL('../scripts/build-validators.mjs', import.meta.url))
  expect(() => execFileSync('node', [script, '--check'], { stdio: 'pipe' })).not.toThrow()
})
