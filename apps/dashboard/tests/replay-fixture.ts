import type { MemoryObserveStore } from '@benchdog-ts/observe'

import {
  HERO_CLICK_SPAN,
  HERO_ORDER_SPAN,
  HERO_SESSION,
  HERO_TRACE,
  heroReplayEvents,
  pageLoadEvents,
  replayRecords,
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
  const records = replayRecords(
    replayId,
    events,
    {
      session: options.session ?? HERO_SESSION,
      user: options.user ?? 'user:1042',
      page: options.page ?? 1,
    },
    options.skip ?? [],
  )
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
