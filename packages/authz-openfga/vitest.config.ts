import { configDefaults, defineConfig } from 'vitest/config'

// The tests in tests/services need an OpenFGA server. `pnpm test:authz-services` runs them.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, 'tests/services/**'] },
})
