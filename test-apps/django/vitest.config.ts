import { defineConfig } from 'vitest/config'

// The root `pnpm test` does not run this project, because it needs uv. `pnpm python:check` runs it.
export default defineConfig({
  test: {
    include: ['contract.test.ts', 'authz.test.ts'],
    // Each test starts a Python server.
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
})
