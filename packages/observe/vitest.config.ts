import { configDefaults, defineConfig } from 'vitest/config'

// The tests in tests/databases need ClickHouse and the OTel Collector. `pnpm test:observe` runs them.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, 'tests/databases/**'] },
})
