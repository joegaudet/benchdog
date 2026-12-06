import { defineConfig } from 'vitest/config'

// The live tests run only when the BENCHDOG_LIVE_WORKOS_* secrets exist (ADR 0106).
const live = Boolean(process.env.BENCHDOG_LIVE_WORKOS_CLIENT_SECRET)

export default defineConfig({
  test: {
    include: live ? ['tests/live/**/*.test.ts'] : [],
    passWithNoTests: true,
    testTimeout: 30_000,
  },
})
