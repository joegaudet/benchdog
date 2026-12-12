import { configDefaults, defineConfig } from 'vitest/config'

// The tests in tests/databases need a PostgreSQL server. `pnpm test:databases` runs them.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, 'tests/databases/**'] },
})
