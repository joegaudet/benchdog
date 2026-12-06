import { configDefaults, defineConfig } from 'vitest/config'

// The tests in tests/databases need PostgreSQL and MySQL. `pnpm test:databases` runs them.
// The SQLite setup runs `prisma db push` (a CLI process), which is slow when many test files run
// at once, so hooks get more time.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, 'tests/databases/**'], hookTimeout: 120_000 },
})
