import { defineConfig } from 'vitest/config'

// A zone that is not UTC: the CI runner is on UTC, and a time zone bug shows only off UTC.
export default defineConfig({
  test: {
    include: ['tests/databases/**/*.test.ts'],
    env: { TZ: 'America/Toronto' },
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
})
