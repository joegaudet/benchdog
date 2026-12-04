import { replayChunkSummary } from '@benchdog-ts/core'
import type { ReplayEvent } from '@benchdog-ts/core'
import type { MemoryObserveStore } from '@benchdog-ts/observe'

import {
  HERO_SESSION,
  HERO_USER_AGENT,
  heroReplayEvents,
  pageLoadEvents,
} from 'benchdog-dashboard/demo-replay'

const resource = (environment: string) => ({
  attributes: [
    { key: 'deployment.environment.name', value: { stringValue: environment } },
    { key: 'service.name', value: { stringValue: 'shop-web' } },
    { key: 'service.version', value: { stringValue: '2026.12.4' } },
  ],
})

const ns = (ms: number) => `${BigInt(Math.round(ms)) * 1_000_000n}`

interface ReplayOptions {
  environment?: string
  page?: number
  user?: string
  session?: string
  /** The `seq` numbers to leave out: a gap in the data. */
  skip?: number[]
}

/**
 * Puts the events of one replay in the store as the SDK sends them: one chunk for each 5 s, with
 * the summary attributes of OBSERVE.md section 8.2.
 */
export function ingestReplay(
  store: MemoryObserveStore,
  replayId: string,
  events: unknown[],
  options: ReplayOptions = {},
): void {
  const list = events as ReplayEvent[]
  const start = list[0]?.timestamp ?? 0
  const chunks: ReplayEvent[][] = []
  for (const e of list) {
    const at = Math.floor((e.timestamp - start) / 5000)
    ;(chunks[at] ??= []).push(e)
  }
  // The SDK sends no empty chunk, so the seq numbers count the windows with events.
  const records = chunks
    .filter(Boolean)
    .map((chunk, seq) => ({ chunk, seq }))
    .filter(c => !(options.skip ?? []).includes(c.seq))
    .map(({ chunk, seq }) => {
      const sum = replayChunkSummary(chunk)
      const attributes: Record<string, string> = {
        'benchdog.replay.id': replayId,
        'benchdog.replay.seq': String(seq),
        'session.id': options.session ?? HERO_SESSION,
        'user.id': options.user ?? 'user:1042',
        'benchdog.replay.page': String(options.page ?? 1),
        'benchdog.replay.errors': String(sum.errors),
        'benchdog.replay.failed_requests': String(sum.failedRequests),
        'benchdog.replay.rage_clicks': String(sum.rageClicks),
        'benchdog.replay.dead_clicks': String(sum.deadClicks),
        'benchdog.replay.console_errors': String(sum.consoleErrors),
        'benchdog.replay.active_ms': String(sum.activeMs),
        ...(seq === 0
          ? {
              'benchdog.replay.url':
                ((chunk.find(e => e.type === 4)?.data as { href?: string }) ?? {}).href ?? '',
              'user_agent.original': HERO_USER_AGENT,
            }
          : {}),
      }
      return {
        timeUnixNano: ns(chunk.at(-1)!.timestamp),
        eventName: 'benchdog.replay',
        body: { stringValue: JSON.stringify(chunk) },
        attributes: Object.entries(attributes).map(([key, value]) => ({
          key,
          value: { stringValue: value },
        })),
      }
    })
  store.ingestLogs({
    resourceLogs: [
      {
        resource: resource(options.environment ?? 'development'),
        scopeLogs: [{ logRecords: records }],
      },
    ],
  })
}

/**
 * The 3 page loads of the hero session in the store: `replay-product`, `replay-checkout` (the
 * hero, at `start`) and `replay-orders`. Gives the start of the hero.
 */
export function ingestHeroSession(
  store: MemoryObserveStore,
  start = Date.now() - 3_600_000,
  environment = 'development',
): number {
  ingestReplay(
    store,
    'replay-product',
    pageLoadEvents(start - 120_000, 'https://shop.example/products/oak-desk', 1, 'Oak desk'),
    { page: 1, environment },
  )
  ingestReplay(store, 'replay-checkout', heroReplayEvents(start), { page: 2, environment })
  ingestReplay(
    store,
    'replay-orders',
    pageLoadEvents(start + 120_000, 'https://shop.example/account/orders', 3, 'Your orders'),
    { page: 3, environment },
  )
  return start
}
