// The shared Ember Workbench footer is current on each page: the landing page and the guide.
// It runs in `pnpm test` (`node --test scripts/*.test.mjs`). To fix a failure, run
// `node scripts/workbench-footer/footer.mjs`.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const kit = new URL('./workbench-footer/footer.mjs', import.meta.url)

test('the Ember Workbench footer is current on each page', async () => {
  assert.ok(existsSync(kit), 'scripts/workbench-footer/ is missing')
  const { check } = await import(kit.href)
  assert.deepEqual(check(root), [])
})
