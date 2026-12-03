import type { Json } from '@benchdog-ts/client'
import { getContext } from '@ember/test-helpers'
import type { TestContext } from '@ember/test-helpers'

import type BenchdogService from './services/benchdog.ts'

interface Hooks {
  beforeEach(fn: (this: TestContext) => void | Promise<void>): void
}

const service = (owner: TestContext['owner']) => owner.lookup('service:benchdog') as BenchdogService

/**
 * Gives each test a Benchdog with these values and no network:
 *
 * ```ts
 * setupBenchdog(hooks, { 'new-checkout': true })
 * ```
 */
export function setupBenchdog(hooks: Hooks, values: Record<string, Json> = {}): void {
  hooks.beforeEach(function () {
    service(this.owner).configure({
      live: false,
      payload: {
        generatedAt: new Date(0).toISOString(),
        flags: Object.fromEntries(
          Object.entries(values).map(([k, v]) => [k, { value: v, variation: null }]),
        ),
      },
    })
  })
}

/** Sets one flag value in the current test. Templates re-render. */
export function setFlag(key: string, value: Json): void {
  const { owner } = getContext() as TestContext
  service(owner).override(key as never, value as never)
}

export { ToolbarFlagHarness, ToolbarHarness } from './toolbar.harness.ts'
