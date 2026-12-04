import { replayChunkSummary } from '@benchdog-ts/core'
import type { ReplayEvent } from '@benchdog-ts/core'
import type { MemoryObserveStore } from '@benchdog-ts/observe'

import {
  HERO_CLICK_SPAN,
  HERO_ORDER_SPAN,
  HERO_SESSION,
  HERO_TRACE,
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

/** The attributes of a browser span of the hero replay: the Collector keeps its trace. */
const REPLAY_SPAN = [
  { key: 'benchdog.replay', value: { boolValue: true } },
  { key: 'benchdog.replay.id', value: { stringValue: 'replay-checkout' } },
]

const serviceResource = (service: string) => ({
  attributes: [
    { key: 'deployment.environment.name', value: { stringValue: 'development' } },
    { key: 'service.name', value: { stringValue: service } },
    { key: 'service.version', value: { stringValue: '2026.12.4' } },
  ],
})

/** The backend of the failed POST /orders: the Rails span, the Stripe span and the log. */
export function ingestOrderTrace(store: MemoryObserveStore, start: number) {
  const at = start + 55_100
  store.ingestTraces({
    resourceSpans: [
      {
        resource: serviceResource('shop-web'),
        scopeSpans: [
          {
            spans: [
              {
                traceId: HERO_TRACE,
                spanId: HERO_CLICK_SPAN,
                name: 'click [data-test-place-order]',
                startTimeUnixNano: ns(start + 53_000),
                endTimeUnixNano: ns(start + 56_500),
                attributes: REPLAY_SPAN,
              },
              {
                traceId: HERO_TRACE,
                spanId: HERO_ORDER_SPAN,
                parentSpanId: HERO_CLICK_SPAN,
                name: 'POST /orders',
                kind: 3,
                startTimeUnixNano: ns(at),
                endTimeUnixNano: ns(at + 1290),
                attributes: [
                  { key: 'feature_flag.new-checkout', value: { stringValue: 'two-step' } },
                ],
              },
            ],
          },
        ],
      },
      {
        resource: serviceResource('shop-api'),
        scopeSpans: [
          {
            spans: [
              {
                traceId: HERO_TRACE,
                spanId: 'b000000000000001',
                parentSpanId: HERO_ORDER_SPAN,
                name: 'OrdersController#create',
                kind: 2,
                startTimeUnixNano: ns(at + 20),
                endTimeUnixNano: ns(at + 1270),
              },
              {
                traceId: HERO_TRACE,
                spanId: 'b000000000000002',
                parentSpanId: 'b000000000000001',
                name: 'Stripe charge',
                kind: 3,
                startTimeUnixNano: ns(at + 100),
                endTimeUnixNano: ns(at + 1200),
                status: { code: 2, message: 'card_declined' },
              },
            ],
          },
        ],
      },
    ],
  })
  store.ingestLogs({
    resourceLogs: [
      {
        resource: serviceResource('shop-api'),
        scopeLogs: [
          {
            logRecords: [
              {
                timeUnixNano: ns(at + 1210),
                severityText: 'ERROR',
                severityNumber: 17,
                traceId: HERO_TRACE,
                spanId: 'b000000000000002',
                body: { stringValue: 'Stripe::CardError: Your card was declined.' },
              },
            ],
          },
        ],
      },
    ],
  })
}

/** The browser error record of the hero replay, with a minified stack. */
export function ingestHeroError(store: MemoryObserveStore, start: number) {
  store.ingestLogs({
    resourceLogs: [
      {
        resource: serviceResource('shop-web'),
        scopeLogs: [
          {
            logRecords: [
              {
                timeUnixNano: ns(start + 56_400),
                severityText: 'ERROR',
                severityNumber: 17,
                traceId: HERO_TRACE,
                spanId: HERO_ORDER_SPAN,
                attributes: [
                  { key: 'exception.type', value: { stringValue: 'CardError' } },
                  { key: 'exception.message', value: { stringValue: 'Your card was declined.' } },
                  {
                    key: 'exception.stacktrace',
                    value: {
                      stringValue:
                        'CardError: Your card was declined.\n    at a (https://shop.example/assets/app-3f9a2c1d.js:1:101)',
                    },
                  },
                  { key: 'benchdog.fingerprint', value: { stringValue: 'f'.repeat(64) } },
                  { key: 'benchdog.replay.id', value: { stringValue: 'replay-checkout' } },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
}
