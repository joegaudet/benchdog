// The Observe data of the live demo: a small shop with a browser app, a Rails API, Sidekiq, a
// Python service and a Node service. All times are relative to now, in the last 6 days. A seeded
// random generator makes the same data on each load, so the tests are stable.
import { MemoryObserveConfigStore, eventRecord, otlpAttributes } from '@benchdog-ts/core'
import type { AuditInput, EventsFile, Experiment, ObserveConfigChange } from '@benchdog-ts/core'
import { MemoryObserveStore } from '@benchdog-ts/observe'
import type { OtlpLogRecord, OtlpSpan } from '@benchdog-ts/observe'

/** The trace id of the checkout story. */
export const HERO_TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736'
/** The replay of the checkout story. */
const HERO_REPLAY = 'replay-checkout'

const ENV = 'staging'
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
/** Release 1.2 of the web app and the API goes out 3 days ago. */
const DEPLOY_AGO = 3 * DAY

const ns = (ms: number) => `${BigInt(Math.round(ms)) * 1_000_000n}`

/** Mulberry32: a small seeded generator, so that each load makes the same data. */
function generator(seed: number) {
  let a = seed
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
    hex: (bytes: number) =>
      Array.from({ length: bytes * 2 }, () => Math.floor(next() * 16).toString(16)).join(''),
    /** A normal value (Box-Muller). */
    normal: (mean: number, sd: number) =>
      mean + sd * Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
  }
}

type Service = 'shop-web' | 'shop-api' | 'shop-worker' | 'shop-recs' | 'shop-notify'

const LANGUAGE: Record<Service, string> = {
  'shop-web': 'webjs',
  'shop-api': 'ruby',
  'shop-worker': 'ruby',
  'shop-recs': 'python',
  'shop-notify': 'nodejs',
}

/** The OTLP resource of a service and its release. */
const resource = (key: string) => {
  const [service, version] = key.split(' ') as [Service, string]
  return {
    attributes: otlpAttributes({
      'service.name': service,
      'service.version': version,
      'deployment.environment.name': ENV,
      'telemetry.sdk.language': LANGUAGE[service],
    }),
  }
}

/** Collects the log records and the spans of each resource (a service and its release). */
function batches(now: number) {
  const logs = new Map<string, OtlpLogRecord[]>()
  const spans = new Map<string, OtlpSpan[]>()
  // The web app and the API run 1.2 after the deploy, else 1.1. The other services run 1.0.
  const key = (service: Service, at: number) =>
    service === 'shop-web' || service === 'shop-api'
      ? `${service} ${at > now - DEPLOY_AGO ? '1.2' : '1.1'}`
      : `${service} 1.0`
  const add = <T>(map: Map<string, T[]>, k: string, item: T) => {
    const list = map.get(k)
    if (list) list.push(item)
    else map.set(k, [item])
  }
  return {
    log: (service: Service, at: number, record: OtlpLogRecord) =>
      add(logs, key(service, at), { timeUnixNano: ns(at), ...record }),
    span: (service: Service, span: OtlpSpan) =>
      add(spans, key(service, Number(BigInt(span.startTimeUnixNano) / 1_000_000n)), span),
    into(store: MemoryObserveStore) {
      store.ingestLogs({
        resourceLogs: [...logs].map(([k, logRecords]) => ({
          resource: resource(k),
          scopeLogs: [{ scope: { name: 'benchdog' }, logRecords }],
        })),
      })
      store.ingestTraces({
        resourceSpans: [...spans].map(([k, list]) => ({
          resource: resource(k),
          scopeSpans: [{ scope: { name: 'benchdog' }, spans: list }],
        })),
      })
    },
  }
}

const SEVERITY = { DEBUG: 5, INFO: 9, WARN: 13, ERROR: 17 } as const
type Level = keyof typeof SEVERITY

const KIND = { internal: 1, server: 2, client: 3, producer: 4, consumer: 5 } as const

interface SpanInput {
  service: Service
  name: string
  kind: keyof typeof KIND
  start: number
  ms: number
  parent?: string
  error?: string
  attributes?: Record<string, unknown>
}

/** The issues: an exception type and message, the service, the frame and the breadcrumbs. */
const ISSUES = [
  {
    fingerprint: 'a3f1c2e4b5d6a7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f70',
    service: 'shop-web' as Service,
    type: 'TypeError',
    message: "Cannot read properties of undefined (reading 'price')",
    stack: (message: string) =>
      `TypeError: ${message}\n    at a (https://shop.example/assets/app-3f9a2c1d.js:1:101)\n    at https://shop.example/assets/vendor-91b2.js:2:4410`,
    path: '/cart',
    weight: 5,
    releases: ['1.1', '1.2'],
  },
  {
    fingerprint: 'b7e2d1c0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2',
    service: 'shop-api' as Service,
    type: 'Stripe::CardError',
    message: 'Your card was declined.',
    stack: (message: string) =>
      `Stripe::CardError: ${message}\n    app/services/payments/charge.rb:42:in 'Payments::Charge#call'\n    app/controllers/orders_controller.rb:18:in 'OrdersController#create'`,
    path: '/orders',
    weight: 4,
    releases: ['1.1', '1.2'],
  },
  {
    fingerprint: 'c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3',
    service: 'shop-web' as Service,
    type: 'ChunkLoadError',
    message: 'Loading chunk 417 failed.',
    stack: (message: string) =>
      `ChunkLoadError: ${message}\n    at https://shop.example/assets/app-3f9a2c1d.js:1:2210`,
    path: '/products/42',
    weight: 2,
    releases: ['1.2'],
  },
  {
    fingerprint: 'd9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8',
    service: 'shop-api' as Service,
    type: 'ActiveRecord::Deadlocked',
    message: 'PG::TRDeadlockDetected: ERROR:  deadlock detected',
    stack: (message: string) =>
      `ActiveRecord::Deadlocked: ${message}\n    app/models/inventory.rb:27:in 'Inventory.reserve!'\n    app/jobs/inventory_sync_job.rb:9:in 'InventorySyncJob#perform'`,
    path: '/orders',
    weight: 2,
    releases: ['1.1'],
  },
  {
    // The regressed issue: resolved in 1.2 two days ago, and back in 1.2 since then.
    fingerprint: 'e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4',
    service: 'shop-web' as Service,
    type: 'RangeError',
    message: 'Invalid currency code: undefined',
    stack: (message: string) =>
      `RangeError: ${message}\n    at new NumberFormat (<anonymous>)\n    at https://shop.example/assets/app-3f9a2c1d.js:1:3120`,
    path: '/checkout',
    weight: 3,
    releases: ['1.1', '1.2'],
  },
] as const

const REGRESSED = ISSUES[4]
const RESOLVED_AGO = 2 * DAY

/** The source map of the release 1.2 app bundle: column 101 of line 1 is `renderCart`. */
const CART_MAP = JSON.stringify({
  version: 3,
  sources: ['src/cart.ts'],
  names: ['renderCart'],
  mappings: 'oGASEA',
})

const ROUTES = [
  {
    route: 'products.index',
    path: '/products',
    api: 'GET /products',
    action: 'ProductsController#index',
  },
  {
    route: 'products.show',
    path: '/products/42',
    api: 'GET /products/:id',
    action: 'ProductsController#show',
  },
  { route: 'cart', path: '/cart', api: 'GET /cart', action: 'CartsController#show' },
  {
    route: 'checkout',
    path: '/checkout',
    api: 'POST /checkout/quote',
    action: 'CheckoutController#quote',
  },
  {
    route: 'account.orders',
    path: '/account/orders',
    api: 'GET /orders',
    action: 'OrdersController#index',
  },
] as const

/** The rrweb events of a short session: a meta event, a page with masked text, moves and clicks. */
function replayEvents(start: number, path: string, heading: string, steps: number) {
  const el = (id: number, tagName: string, childNodes: unknown[], attributes = {}) => ({
    type: 2,
    tagName,
    attributes,
    childNodes,
    id,
  })
  const text = (id: number, textContent: string) => ({ type: 3, textContent, id })
  const events: unknown[] = [
    {
      type: 4,
      timestamp: start,
      data: { href: `https://shop.example${path}`, width: 960, height: 540 },
    },
    {
      type: 2,
      timestamp: start,
      data: {
        initialOffset: { top: 0, left: 0 },
        node: {
          type: 0,
          id: 1,
          childNodes: [
            { type: 1, name: 'html', publicId: '', systemId: '', id: 2 },
            el(3, 'html', [
              el(4, 'head', [
                el(20, 'style', [
                  text(
                    21,
                    'body{font:16px system-ui;margin:0;background:#f7f7f5;color:#222}header{background:#1f3a2e;color:#fff;padding:14px 24px;font-weight:600}main{padding:24px;max-width:640px}.card{background:#fff;border-radius:8px;padding:16px;margin:12px 0;box-shadow:0 1px 3px #0002}button{background:#1f3a2e;color:#fff;border:0;border-radius:6px;padding:10px 18px;font-size:15px}',
                  ),
                ]),
              ]),
              el(5, 'body', [
                el(6, 'header', [text(7, 'Alder Shop')]),
                el(8, 'main', [
                  el(9, 'h1', [text(10, heading)]),
                  // The RUM masks the text of the page: only the shape of the words is sent.
                  el(11, 'div', [text(12, '**** ******* · *** ****** **')], { class: 'card' }),
                  el(13, 'div', [text(14, '****** ***** · $128.40')], { class: 'card' }),
                  el(
                    15,
                    'button',
                    [text(16, heading === 'Checkout' ? 'Place order' : 'Add to cart')],
                    {
                      'data-test-place-order': '',
                    },
                  ),
                ]),
              ]),
            ]),
          ],
        },
      },
    },
  ]
  for (let i = 1; i <= steps; i++) {
    events.push({
      type: 3,
      timestamp: start + i * 700,
      data: { source: 1, positions: [{ x: 80 + i * 30, y: 120 + i * 18, id: 8, timeOffset: 0 }] },
    })
  }
  events.push({
    type: 3,
    timestamp: start + steps * 700 + 400,
    data: { source: 2, type: 2, id: 15, x: 120, y: 300 },
  })
  return events
}

/** Builds the Observe store and the Observe config store of the demo. */
export async function seedObserve(now = Date.now()) {
  const rand = generator(20261204)
  const out = batches(now)
  const store = new MemoryObserveStore()
  const config = new MemoryObserveConfigStore()

  const addSpan = (traceId: string, s: SpanInput) => {
    const spanId = rand.hex(8)
    out.span(s.service, {
      traceId,
      spanId,
      ...(s.parent ? { parentSpanId: s.parent } : {}),
      name: s.name,
      kind: KIND[s.kind],
      startTimeUnixNano: ns(s.start),
      endTimeUnixNano: ns(s.start + s.ms),
      attributes: otlpAttributes(s.attributes ?? {}),
      ...(s.error ? { status: { code: 2, message: s.error } } : {}),
    })
    return spanId
  }
  const addLog = (
    service: Service,
    at: number,
    level: Level,
    body: string,
    trace?: { traceId: string; spanId: string },
    attributes: Record<string, unknown> = {},
  ) =>
    out.log(service, at, {
      severityText: level,
      severityNumber: SEVERITY[level],
      body: { stringValue: body },
      ...(trace ?? {}),
      attributes: otlpAttributes(attributes),
    })
  const addEvent = (
    name: string,
    at: number,
    properties: Record<string, unknown>,
    who: { actor?: string; anonymousId?: string; session?: string },
  ) =>
    out.log('shop-web', at, {
      ...eventRecord({
        name,
        properties,
        time: new Date(at).toISOString(),
        actor: who.actor ?? null,
        anonymousId: who.anonymousId ?? null,
        session: who.session ?? null,
      }),
    })

  // ---- The checkout story: one trace across the browser, the API and Sidekiq ----
  const t0 = now - 6 * MIN
  const hero = HERO_TRACE_ID
  const flag = { 'feature_flag.new-checkout': 'on' }
  const click = addSpan(hero, {
    service: 'shop-web',
    name: 'click [data-test-place-order]',
    kind: 'internal',
    start: t0,
    ms: 1460,
    attributes: { ...flag, 'benchdog.replay': true, 'benchdog.replay.id': HERO_REPLAY },
  })
  const route = addSpan(hero, {
    service: 'shop-web',
    name: 'route checkout.confirm',
    kind: 'internal',
    start: t0 + 6,
    ms: 1430,
    parent: click,
    attributes: { 'route.to': 'checkout.confirm', 'route.from': 'checkout', ...flag },
  })
  const fetchSpan = addSpan(hero, {
    service: 'shop-web',
    name: 'POST /orders',
    kind: 'client',
    start: t0 + 18,
    ms: 1290,
    parent: route,
    attributes: {
      'http.request.method': 'POST',
      'url.full': 'https://shop.example/api/orders',
      'http.response.status_code': 201,
    },
  })
  const request = addSpan(hero, {
    service: 'shop-api',
    name: 'OrdersController#create',
    kind: 'server',
    start: t0 + 40,
    ms: 1240,
    parent: fetchSpan,
    attributes: {
      'http.request.method': 'POST',
      'http.route': '/orders',
      'http.response.status_code': 201,
      'code.function': 'create',
      'code.namespace': 'OrdersController',
      ...flag,
    },
  })
  addSpan(hero, {
    service: 'shop-api',
    name: 'SELECT products',
    kind: 'client',
    start: t0 + 52,
    ms: 9,
    parent: request,
    attributes: {
      'db.system': 'postgresql',
      'db.statement': 'SELECT "products".* FROM "products" WHERE "products"."id" IN ($1, $2, $3)',
    },
  })
  const insert = addSpan(hero, {
    service: 'shop-api',
    name: 'INSERT orders',
    kind: 'client',
    start: t0 + 66,
    ms: 14,
    parent: request,
    attributes: {
      'db.system': 'postgresql',
      'db.statement': 'INSERT INTO "orders" ("user_id", "total", "currency") VALUES ($1, $2, $3)',
    },
  })
  const ai = addSpan(hero, {
    service: 'shop-api',
    name: 'chat claude-sonnet-4-5',
    kind: 'client',
    start: t0 + 96,
    ms: 1120,
    parent: request,
    attributes: {
      'gen_ai.operation.name': 'chat',
      'gen_ai.provider.name': 'anthropic',
      'gen_ai.request.model': 'claude-sonnet-4-5',
      'gen_ai.response.model': 'claude-sonnet-4-5',
      'gen_ai.usage.input_tokens': 812,
      'gen_ai.usage.output_tokens': 164,
      'benchdog.gen_ai.cost_usd': 0.0049,
    },
  })
  const job = addSpan(hero, {
    service: 'shop-worker',
    name: 'ReceiptJob perform',
    kind: 'consumer',
    start: t0 + 1300,
    ms: 150,
    parent: request,
    attributes: { 'messaging.system': 'sidekiq', 'messaging.destination.name': 'mailers' },
  })
  addLog('shop-api', t0 + 41, 'INFO', 'Started POST "/orders" for 203.0.113.7', {
    traceId: hero,
    spanId: request,
  })
  addLog('shop-api', t0 + 81, 'INFO', 'Order 10482 placed: 3 items, total 128.40 USD', {
    traceId: hero,
    spanId: insert,
  })
  addLog(
    'shop-api',
    t0 + 1217,
    'DEBUG',
    'Order note made by claude-sonnet-4-5 in 1120 ms (976 tokens)',
    { traceId: hero, spanId: ai },
  )
  addLog('shop-api', t0 + 1281, 'INFO', 'Completed 201 Created in 1240ms', {
    traceId: hero,
    spanId: request,
  })
  addLog('shop-worker', t0 + 1450, 'INFO', 'ReceiptJob done: receipt sent for order 10482', {
    traceId: hero,
    spanId: job,
  })

  // ---- More traces: each route, some slow, some with errors ----
  for (let i = 0; i < 260; i++) {
    const at = now - 15 * MIN - rand.next() * 6 * DAY
    const traceId = rand.hex(16)
    const shape = rand.next()
    if (shape < 0.55) {
      const r = rand.pick(ROUTES)
      const slow = rand.next() < 0.08
      const failed = rand.next() < 0.05
      const ms = slow ? rand.int(1800, 4200) : rand.int(40, 260)
      const routeSpan = addSpan(traceId, {
        service: 'shop-web',
        name: `route ${r.route}`,
        kind: 'internal',
        start: at,
        ms: ms + 30,
        attributes: { 'route.to': r.route },
      })
      const [method, path] = r.api.split(' ') as [string, string]
      const client = addSpan(traceId, {
        service: 'shop-web',
        name: r.api,
        kind: 'client',
        start: at + 5,
        ms: ms + 10,
        parent: routeSpan,
        attributes: {
          'http.request.method': method,
          'http.response.status_code': failed ? 500 : 200,
        },
      })
      const server = addSpan(traceId, {
        service: 'shop-api',
        name: r.action,
        kind: 'server',
        start: at + 10,
        ms,
        parent: client,
        ...(failed ? { error: 'PG::ConnectionBad: connection to server lost' } : {}),
        attributes: {
          'http.request.method': method,
          'http.route': path,
          'http.response.status_code': failed ? 500 : 200,
        },
      })
      addSpan(traceId, {
        service: 'shop-api',
        name: `SELECT ${r.route.split('.')[0]}`,
        kind: 'client',
        start: at + 14,
        ms: slow ? ms - 40 : rand.int(2, 20),
        parent: server,
        attributes: { 'db.system': 'postgresql' },
      })
      if (r.route === 'products.show' && rand.next() < 0.6) {
        const recs = addSpan(traceId, {
          service: 'shop-recs',
          name: 'GET /recommendations',
          kind: 'server',
          start: at + 30,
          ms: rand.int(20, 90),
          parent: server,
          attributes: { 'http.route': '/recommendations' },
        })
        addLog('shop-recs', at + 31, 'INFO', `Ranked 24 products for product 42 (model v7)`, {
          traceId,
          spanId: recs,
        })
      }
      if (failed) {
        addLog(
          'shop-api',
          at + 10 + ms,
          'ERROR',
          `Completed 500 Internal Server Error in ${ms}ms`,
          { traceId, spanId: server },
        )
      } else if (slow) {
        addLog('shop-api', at + 10 + ms, 'WARN', `Slow request: ${r.action} took ${ms}ms`, {
          traceId,
          spanId: server,
        })
      } else if (rand.next() < 0.5) {
        addLog('shop-api', at + 10 + ms, 'INFO', `Completed 200 OK in ${ms}ms`, {
          traceId,
          spanId: server,
        })
      }
    } else if (shape < 0.75) {
      const name = rand.pick([
        'ReceiptJob perform',
        'InventorySyncJob perform',
        'AbandonedCartJob perform',
      ])
      const slow = name === 'InventorySyncJob perform' && rand.next() < 0.3
      const ms = slow ? rand.int(6000, 14000) : rand.int(30, 400)
      const spanId = addSpan(traceId, {
        service: 'shop-worker',
        name,
        kind: 'consumer',
        start: at,
        ms,
        attributes: { 'messaging.system': 'sidekiq' },
      })
      addLog(
        'shop-worker',
        at + ms,
        slow ? 'WARN' : 'INFO',
        `${name.split(' ')[0]} done in ${ms}ms`,
        { traceId, spanId },
      )
    } else if (shape < 0.88) {
      const ms = rand.int(60, 900)
      const failed = rand.next() < 0.1
      const server = addSpan(traceId, {
        service: 'shop-notify',
        name: 'POST /notify',
        kind: 'server',
        start: at,
        ms,
        ...(failed ? { error: 'ETIMEDOUT smtp.example.net:587' } : {}),
        attributes: { 'http.route': '/notify' },
      })
      addSpan(traceId, {
        service: 'shop-notify',
        name: 'smtp send',
        kind: 'client',
        start: at + 5,
        ms: ms - 10,
        parent: server,
        ...(failed ? { error: 'ETIMEDOUT' } : {}),
      })
      addLog(
        'shop-notify',
        at + ms,
        failed ? 'ERROR' : 'INFO',
        failed ? 'Email send failed: ETIMEDOUT smtp.example.net:587' : 'Email sent: order_shipped',
        { traceId, spanId: server },
      )
    } else {
      // A product summary from a small model, in the Python service.
      const ms = rand.int(300, 1400)
      const server = addSpan(traceId, {
        service: 'shop-recs',
        name: 'POST /summaries',
        kind: 'server',
        start: at,
        ms: ms + 20,
        attributes: { 'http.route': '/summaries' },
      })
      const input = rand.int(300, 900)
      const output = rand.int(60, 200)
      const failed = rand.next() < 0.06
      const call = addSpan(traceId, {
        service: 'shop-recs',
        name: 'chat claude-haiku-4-5',
        kind: 'client',
        start: at + 10,
        ms,
        parent: server,
        ...(failed ? { error: 'overloaded_error' } : {}),
        attributes: {
          'gen_ai.operation.name': 'chat',
          'gen_ai.provider.name': 'anthropic',
          'gen_ai.request.model': 'claude-haiku-4-5',
          'gen_ai.response.model': 'claude-haiku-4-5',
          'gen_ai.usage.input_tokens': input,
          'gen_ai.usage.output_tokens': output,
          'benchdog.gen_ai.cost_usd': Math.round((input * 1 + output * 5) / 1000) / 1000,
        },
      })
      addLog(
        'shop-recs',
        at + ms,
        failed ? 'WARN' : 'DEBUG',
        failed ? 'Model overloaded, retry in 2s' : `Summary made in ${ms} ms`,
        { traceId, spanId: call },
      )
    }
  }

  // ---- RUM: web vitals and page views (records with `benchdog.kind`, not events) ----
  for (let i = 0; i < 24; i++) {
    const at = now - 20 * MIN - rand.next() * 6 * DAY
    const session = `s-${rand.hex(6)}`
    const path = rand.pick(ROUTES).path
    out.log('shop-web', at, {
      attributes: otlpAttributes({
        'benchdog.kind': 'page_view',
        'url.path': path,
        'session.id': session,
      }),
    })
    const vitals = {
      LCP: rand.int(900, 3800),
      CLS: Math.round(rand.next() * 0.3 * 1e4) / 1e4,
      INP: rand.int(40, 420),
    }
    for (const [name, value] of Object.entries(vitals)) {
      out.log('shop-web', at + 4000, {
        attributes: otlpAttributes({
          'benchdog.kind': 'web_vital',
          'web_vital.name': name,
          'web_vital.value': value,
          'session.id': session,
        }),
      })
    }
  }

  // ---- The experiment: exposures of `new-checkout`, then orders and failed payments ----
  const units = 360
  const started = now - 6 * DAY
  for (let i = 0; i < units; i++) {
    const actor = `user:${1000 + i}`
    const session = `s-${rand.hex(6)}`
    const variant = i % 2 === 0 ? 'off' : 'on'
    const at = started + 10 * MIN + rand.next() * 5 * DAY
    addEvent('page_view', at - 3 * MIN, { path: '/cart' }, { actor, session })
    addEvent(
      'checkout_started',
      at - MIN,
      { cart_value: 100, items: rand.int(1, 5) },
      { actor, session },
    )
    addEvent(
      'feature_flag.evaluation',
      at,
      { 'feature_flag.key': 'new-checkout', 'feature_flag.result.variant': variant },
      { actor, session },
    )
    // The treatment sells about 4% more for each unit.
    const total = Math.round(rand.normal(variant === 'on' ? 104 : 100, 10) * 100) / 100
    addEvent(
      'order_placed',
      at + 2 * MIN,
      { order_id: `o-${20000 + i}`, total, currency: 'USD', items: rand.int(1, 5) },
      { actor, session },
    )
    if (rand.next() < 0.04)
      addEvent('payment_failed', at + MIN, { reason: 'card_declined' }, { actor, session })
  }
  // Anonymous page views, and events that the events file rejects.
  for (let i = 0; i < 180; i++) {
    const at = now - 30 * MIN - rand.next() * 6 * DAY
    addEvent(
      'page_view',
      at,
      { path: rand.pick(ROUTES).path },
      { anonymousId: `anon-${rand.hex(4)}` },
    )
  }
  const reject = (name: string, reason: string, count: number) => {
    for (let i = 0; i < count; i++) {
      out.log('shop-web', now - rand.next() * 5 * DAY, {
        eventName: name,
        attributes: otlpAttributes({ 'benchdog.reject': reason }),
      })
    }
  }
  reject('order_placed', 'REQUIRED /total', 4)
  reject('checkout_started', 'TYPE /items', 2)

  // ---- Errors: 5 issues in 2 releases, one regressed ----
  const breadcrumbs = (path: string) =>
    JSON.stringify([
      'navigate /products',
      'click [data-test-add-to-cart]',
      'POST /cart/items 201',
      `navigate ${path}`,
      'state checkout: cart editing',
      'state checkout: payment submitting',
    ])
  for (const issue of ISSUES) {
    const count = issue.weight * 4
    for (let i = 0; i < count; i++) {
      const release = issue.releases[i % issue.releases.length]!
      // The regressed issue: errors before the resolve, and 3 errors after it.
      const after = issue === REGRESSED && i >= count - 3
      // Each error is older than the checkout story, so that story is the newest trace.
      const at = after
        ? now - 15 * MIN - rand.next() * (RESOLVED_AGO - HOUR)
        : issue === REGRESSED
          ? now - RESOLVED_AGO - HOUR - rand.next() * 3 * DAY
          : release === '1.2'
            ? now - 15 * MIN - rand.next() * (DEPLOY_AGO - HOUR)
            : now - DEPLOY_AGO - HOUR - rand.next() * (2.5 * DAY)
      const traceId = rand.hex(16)
      const web = issue.service === 'shop-web'
      // The span of the error, so that the issue page shows its trace.
      const spanId = addSpan(traceId, {
        service: issue.service,
        name: web ? `route ${issue.path.split('/')[1]}` : 'OrdersController#create',
        kind: web ? 'internal' : 'server',
        start: at - rand.int(20, 200),
        ms: rand.int(220, 400),
        error: `${issue.type}: ${issue.message}`,
      })
      addLog(
        issue.service,
        at,
        'ERROR',
        `${issue.type}: ${issue.message}`,
        { traceId, spanId },
        {
          'exception.type': issue.type,
          'exception.message': issue.message,
          'exception.stacktrace': issue.stack(issue.message),
          'benchdog.fingerprint': issue.fingerprint,
          'url.path': issue.path,
          ...(web ? { 'benchdog.breadcrumbs': breadcrumbs(issue.path) } : {}),
        },
      )
    }
  }
  // The card error of the checkout story, in the hero trace, with its replay.
  addLog(
    'shop-api',
    t0 + 30_000,
    'ERROR',
    `${ISSUES[1].type}: ${ISSUES[1].message}`,
    { traceId: hero, spanId: request },
    {
      'exception.type': ISSUES[1].type,
      'exception.message': ISSUES[1].message,
      'exception.stacktrace': ISSUES[1].stack(ISSUES[1].message),
      'benchdog.fingerprint': ISSUES[1].fingerprint,
      'benchdog.replay.id': HERO_REPLAY,
      'url.path': '/orders',
    },
  )

  // ---- Session replays ----
  const replays = [
    { id: HERO_REPLAY, at: t0 - 4000, path: '/checkout', heading: 'Checkout', actor: 'user:1042' },
    {
      id: 'replay-product',
      at: now - 3 * HOUR,
      path: '/products/42',
      heading: 'Walnut desk lamp',
      actor: '',
    },
    {
      id: 'replay-cart',
      at: now - 26 * HOUR,
      path: '/cart',
      heading: 'Your cart',
      actor: 'user:1187',
    },
  ]
  for (const r of replays) {
    const events = replayEvents(r.at, r.path, r.heading, 6)
    const half = Math.ceil(events.length / 2)
    ;[events.slice(0, half), events.slice(half)].forEach((chunk, seq) =>
      out.log('shop-web', r.at + seq * 2000, {
        eventName: 'benchdog.replay',
        body: { stringValue: JSON.stringify(chunk) },
        attributes: [
          ...otlpAttributes({
            'benchdog.replay.id': r.id,
            'session.id': `session-${r.id}`,
            ...(r.actor ? { 'user.id': r.actor } : { 'benchdog.anonymous_id': 'anon-7f3a' }),
          }),
          { key: 'benchdog.replay.seq', value: { intValue: String(seq) } },
        ],
      }),
    )
  }

  out.into(store)

  // ---- Consent log and a source map ----
  for (const [i, choice] of [
    { analytics: true, marketing: false, replay: true },
    { analytics: true, marketing: true, replay: true },
    { analytics: false, marketing: false, replay: false },
  ].entries()) {
    await store.recordConsent({
      environment: ENV,
      at: new Date(now - (i + 1) * 9 * HOUR).toISOString(),
      subject: `user:${1042 + i * 7}`,
      actor: `user:${1042 + i * 7}`,
      anonymousId: `anon-${i}c4e`,
      choice,
      gpc: i === 2,
      version: '2026-11',
    })
  }
  await store.putSourceMap(ENV, {
    release: '1.2',
    file: 'assets/app-3f9a2c1d.js',
    map: CART_MAP,
    uploadedAt: new Date(now - DEPLOY_AGO).toISOString(),
  })

  // ---- The Observe config: rules, events file, experiment, issue status, alerts ----
  const audit = (reason: string): AuditInput => ({
    actor: { id: 'demo', name: 'Demo' },
    source: 'code',
    reason,
  })
  const write = (change: ObserveConfigChange, reason: string) =>
    config.write(ENV, change, audit(reason))

  await write(
    {
      kind: 'rules',
      rules: {
        redact: [
          { id: 'secrets', action: 'drop', keys: ['password', 'card_number', 'cvc'] },
          { id: 'contact', action: 'mask', detect: ['email', 'phone', 'card'] },
          { id: 'order-ref', action: 'hash', pattern: 'ORD-[0-9]{6}' },
        ],
        salt: 'demo-salt-0f3c9a7e2b5d4f1a8c6e0b9d3a7f5c2e',
        unmask: ['header', 'h1', 'button', '[data-test-price]'],
        consent: { mode: 'opt-in', version: '2026-11', policyUrl: 'https://shop.example/privacy' },
      },
    },
    'Mask contact data, drop secrets',
  )
  const events: EventsFile = {
    events: {
      page_view: {
        description: 'A page opens',
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      },
      checkout_started: {
        description: 'The user opens the checkout',
        type: 'object',
        properties: { cart_value: { type: 'number' }, items: { type: 'integer' } },
        required: ['cart_value', 'items'],
      },
      order_placed: {
        description: 'The API saves an order',
        type: 'object',
        properties: {
          order_id: { type: 'string' },
          total: { type: 'number' },
          currency: { enum: ['USD', 'EUR', 'CAD'] },
          items: { type: 'integer' },
        },
        required: ['order_id', 'total', 'currency'],
        additionalProperties: false,
      },
      payment_failed: {
        description: 'The card is declined or the payment provider fails',
        type: 'object',
        properties: { reason: { enum: ['card_declined', 'timeout', 'fraud'] } },
        required: ['reason'],
      },
      'feature_flag.evaluation': {
        description: 'An exposure of a variant flag (OBSERVE.md section 2)',
        type: 'object',
      },
      signup_completed: {
        description: 'A new account is made',
        type: 'object',
        properties: { plan: { enum: ['free', 'pro'] } },
      },
    },
  }
  await write({ kind: 'events', events }, 'The first events file')
  const experiment: Experiment = {
    key: 'new-checkout-revenue',
    flag: 'new-checkout',
    control: 'off',
    treatments: ['on'],
    primary: {
      id: 'revenue',
      event: 'order_placed',
      aggregate: 'sum',
      property: 'total',
      windowDays: 7,
      direction: 'increase',
    },
    guardrails: [
      {
        id: 'payment-failures',
        event: 'payment_failed',
        aggregate: 'count',
        windowDays: 7,
        direction: 'decrease',
      },
    ],
    minimumEffect: 2,
    status: 'running',
    startedAt: new Date(started).toISOString(),
  }
  await write({ kind: 'experiment', experiment }, 'Test the new checkout')
  await write(
    {
      kind: 'issue',
      issue: {
        fingerprint: REGRESSED.fingerprint,
        state: 'resolved',
        at: new Date(now - RESOLVED_AGO).toISOString(),
        release: '1.2',
      },
    },
    'Fixed the currency of the cart total',
  )
  await write(
    {
      kind: 'alertChannel',
      channel: {
        id: 'payments-slack',
        name: '#payments-alerts',
        kind: 'slack',
        target: 'https://hooks.slack.com/services/T000/B000/demo',
      },
    },
    'Alerts for the payments team',
  )
  await write(
    {
      kind: 'alertChannel',
      channel: {
        id: 'pagerduty',
        name: 'PagerDuty',
        kind: 'webhook',
        target: 'https://events.pagerduty.com/benchdog/demo',
        secret: '5e1f0c3a9b7d2e4f6a8c0b1d3e5f7a9c2b4d6e8f0a1c3e5b7d9f1a3c5e7b9d0f',
      },
    },
    'Page the on-call engineer',
  )
  const rules = [
    {
      id: 'new-issues',
      name: 'New and regressed issues',
      conditions: [{ kind: 'issue.new' }, { kind: 'issue.regressed' }],
      windowMinutes: 15,
      channels: ['payments-slack'],
      enabled: true,
    },
    {
      id: 'checkout-latency',
      name: 'Slow checkout',
      conditions: [{ kind: 'latency', span: 'OrdersController#create', thresholdMs: 1500 }],
      windowMinutes: 30,
      channels: ['payments-slack', 'pagerduty'],
      enabled: true,
    },
    {
      id: 'web-vitals',
      name: 'Slow pages',
      conditions: [
        { kind: 'vital', name: 'LCP', threshold: 2500 },
        { kind: 'errors', threshold: 50 },
        { kind: 'guardrail' },
      ],
      windowMinutes: 60,
      channels: ['pagerduty'],
      enabled: false,
    },
  ] as const
  for (const rule of rules) {
    await write(
      {
        kind: 'alertRule',
        rule: { ...rule, conditions: [...rule.conditions], channels: [...rule.channels] },
      },
      `Add the rule ${rule.name}`,
    )
  }
  return { store, config }
}
