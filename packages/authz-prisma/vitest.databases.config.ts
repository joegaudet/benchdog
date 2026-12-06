import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['tests/databases/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 120_000 },
})
