import { configDefaults, defineConfig } from 'vitest/config'

// The tests in tests/live need a real workos tenant. `pnpm test:authz-live` runs them.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, 'tests/live/**'] },
})
