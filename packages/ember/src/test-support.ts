import type { Json } from '@benchdog-ts/client'
import { getContext } from '@ember/test-helpers'
import type { TestContext } from '@ember/test-helpers'

import type BenchdogService from './services/benchdog.ts'
import type ConsentService from './services/benchdog-consent.ts'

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

export { ConsentBannerHarness, ConsentPreferencesHarness } from './consent.harness.ts'
export type { ConsentCategory } from './consent.harness.ts'

/** A `Storage` in memory, for tests and stories. */
export class MemoryConsentStorage {
  readonly items = new Map<string, string>()
  getItem = (key: string) => this.items.get(key) ?? null
  setItem = (key: string, value: string) => void this.items.set(key, value)
  removeItem = (key: string) => void this.items.delete(key)
}

/** What the consent service of a test sent: each request body, by path. */
export interface ConsentRecorder {
  requests: { path: string; body: unknown }[]
  storage: MemoryConsentStorage
}

/**
 * Gives each test a consent service with storage in memory and no network. It returns the
 * recorder of the test:
 *
 * ```ts
 * const recorder = setupConsent(hooks, { mode: 'opt-in', version: '1' })
 * ```
 */
export function setupConsent(
  hooks: Hooks,
  options: { mode?: 'opt-in' | 'opt-out'; version?: string; gpc?: boolean } = {},
): () => ConsentRecorder {
  let recorder: ConsentRecorder
  hooks.beforeEach(function () {
    recorder = { requests: [], storage: new MemoryConsentStorage() }
    const consent = this.owner.lookup('service:benchdog-consent') as ConsentService
    consent.configure({
      gpc: false,
      ...options,
      storage: recorder.storage,
      session: new MemoryConsentStorage(),
      gtag: null,
      fetch: async (url, init) => {
        recorder.requests.push({
          path: new URL(url, 'http://x').pathname,
          body: JSON.parse(String(init.body)),
        })
        return new Response(null, { status: 204 })
      },
    })
  })
  return () => recorder
}
