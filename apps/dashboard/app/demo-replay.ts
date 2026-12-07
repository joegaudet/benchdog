/**
 * The replays of the demo, the stories and the tests: one session (`s-81c2`) of 3 page loads.
 * Page load 2 (`replay-checkout`) is the hero: a checkout with a failed POST /orders, a card
 * error, a rage click on "Place order" and 30 s with no input. Its events are the rrweb events
 * and the Benchdog events of OBSERVE.md section 8.2, as the RUM SDK writes them.
 */

import { replayChunkSummary } from '@benchdog-ts/core'
import type { ReplayEvent } from '@benchdog-ts/core'

/** The start of the hero replay. Its error is at 00:56.4 (15:20:27.4). */
export const HERO_START = Date.parse('2026-12-04T15:19:31.000Z')
export const HERO_TRACE = '4bf92f3577b34da6a3ce929d0e0e4736'
export const HERO_ORDER_SPAN = '00f067aa0ba902b7'
export const HERO_CLICK_SPAN = '00f067aa0ba90201'
export const HERO_SESSION = 's-81c2'
export const HERO_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

type Node = Record<string, unknown>
let ids = 0
const el = (tagName: string, attributes: Record<string, string>, ...childNodes: Node[]): Node => ({
  type: 2,
  tagName,
  attributes,
  childNodes,
  id: ++ids,
})
const txt = (textContent: string): Node => ({ type: 3, textContent, id: ++ids })
const stars = (text: string) => text.replace(/\S/g, '*')

const STYLE = `
body { margin: 0; font: 15px system-ui, sans-serif; background: #f7f7f5; color: #222; }
header { background: #1f3a2e; color: #fff; padding: 18px 48px; font-weight: 600; }
main { padding: 32px 48px; max-width: 880px; }
h1 { font-size: 28px; margin: 0 0 24px; }
.card { background: #fff; border-radius: 8px; padding: 18px 22px; margin: 0 0 16px; box-shadow: 0 1px 3px #0002; }
label { display: block; font-size: 13px; color: #555; margin-bottom: 6px; }
input { font: inherit; padding: 8px 10px; border: 1px solid #ccc; border-radius: 6px; width: 260px; }
button { font: inherit; background: #1f3a2e; color: #fff; border: 0; border-radius: 6px; padding: 10px 22px; cursor: pointer; }
[role=alert] { margin-top: 18px; border: 1px solid #b42318; color: #b42318; background: #fef3f2; border-radius: 8px; padding: 12px 18px; }
[hidden] { display: none; }
`

/** The ids of the nodes of the hero page that the events refer to. */
interface HeroNodes {
  snapshot: Node
  address: number
  card: number
  placeOrder: number
  editCard: number
  alert: number
  alertText: number
}

function heroPage(): HeroNodes {
  ids = 0
  const address = el('button', { type: 'button', 'data-test-address': '' }, txt('Use this address'))
  const card = el('input', {
    'data-test-card-number': '',
    autocomplete: 'cc-number',
    value: '',
  })
  const placeOrder = el(
    'button',
    { type: 'button', 'data-test-place-order': '' },
    txt('Place order'),
  )
  const editCard = el('button', { type: 'button', 'data-test-edit-card': '' }, txt('Edit card'))
  const alertText = txt('')
  const alert = el('div', { role: 'alert', 'data-test-error': '', hidden: '' }, alertText)
  const doc = {
    type: 0,
    id: ++ids,
    childNodes: [
      { type: 1, name: 'html', publicId: '', systemId: '', id: ++ids },
      el(
        'html',
        { lang: 'en' },
        el('head', {}, el('style', {}, { type: 3, textContent: STYLE, isStyle: true, id: ++ids })),
        el(
          'body',
          {},
          el('header', {}, txt('Alder Shop')),
          el(
            'main',
            {},
            el('h1', {}, txt(stars('Checkout'))),
            el('div', { class: 'card' }, txt(stars('Ana Lopez · 12 Oak Street, Lisbon')), address),
            el(
              'div',
              { class: 'card' },
              el('label', {}, txt(stars('Card number'))),
              card,
              txt(' '),
              editCard,
            ),
            el('div', { class: 'card' }, txt(stars('Oak desk · 1 item · ')), txt('$128.40')),
            placeOrder,
            alert,
          ),
        ),
      ),
    ],
  }
  return {
    snapshot: doc,
    address: address.id as number,
    card: card.id as number,
    placeOrder: placeOrder.id as number,
    editCard: editCard.id as number,
    alert: alert.id as number,
    alertText: alertText.id as number,
  }
}

const bd = (t: number, payload: Record<string, unknown>) => ({
  type: 5,
  timestamp: t,
  data: { tag: 'benchdog', payload },
})
const move = (t: number, x: number, y: number, id: number) => ({
  type: 3,
  timestamp: t,
  data: { source: 1, positions: [{ x, y, id, timeOffset: 0 }] },
})
const click = (t: number, id: number, x: number, y: number) => [
  { type: 3, timestamp: t - 60, data: { source: 2, type: 1, id, x, y } },
  { type: 3, timestamp: t - 20, data: { source: 2, type: 5, id, x, y } },
  { type: 3, timestamp: t, data: { source: 2, type: 2, id, x, y } },
]
/** The time of the mouse path before a click or an input, and the time between its points. */
const PATH_MS = 1000
const STEP_MS = 50

/**
 * Adds a smooth mouse path (FR-4): in the second before each click and input, a mouse position
 * each 50 ms (20 Hz). The path goes from the position of a second before, through the positions
 * that the replay has in that second, to the click (eased), or stays on the input. Out of that
 * second the mouse does not move, so the inactive time stays inactive.
 */
export function withMousePaths(events: unknown[]): unknown[] {
  type E = { type: number; timestamp: number; data: Record<string, unknown> }
  type Point = { t: number; x: number; y: number; id: number }
  const list = events as E[]
  const sorted = [...list].sort((a, b) => a.timestamp - b.timestamp)
  const points: Point[] = []
  for (const e of sorted) {
    if (e.type !== 3 || e.data.source !== 1) continue
    for (const p of e.data.positions as { x: number; y: number; id: number; timeOffset: number }[])
      points.push({ t: e.timestamp + p.timeOffset, x: p.x, y: p.y, id: p.id })
  }
  points.sort((a, b) => a.t - b.t)
  const last = (t: number) => points.filter(p => p.t <= t).at(-1)
  const ease = (share: number) => (share < 0.5 ? 2 * share * share : 1 - (-2 * share + 2) ** 2 / 2)
  const added: unknown[] = []
  for (const e of sorted) {
    const d = e.data as { source?: number; type?: number; x?: number; y?: number; id?: number }
    const isClick = e.type === 3 && d.source === 2 && d.type === 2
    const isInput = e.type === 3 && d.source === 5
    if (!isClick && !isInput) continue
    const t = e.timestamp
    const start = t - PATH_MS
    const before = last(start)
    const inside = points.filter(p => p.t > start && p.t < t)
    const end = isClick ? { t, x: d.x!, y: d.y!, id: d.id! } : last(t)
    if (!end) continue
    const way: Point[] = [...(before ? [{ ...before, t: start }] : []), ...inside, { ...end, t }]
    if (way.length < 2) continue
    for (let at = start + STEP_MS; at <= t; at += STEP_MS) {
      if (points.some(p => Math.abs(p.t - at) < STEP_MS / 2)) continue
      const i = way.findIndex(p => p.t >= at)
      const to = way[i]!
      const from = way[Math.max(0, i - 1)]!
      const share = to.t === from.t ? 1 : ease((at - from.t) / (to.t - from.t))
      const point = {
        t: at,
        x: Math.round(from.x + (to.x - from.x) * share),
        y: Math.round(from.y + (to.y - from.y) * share),
        id: to.id,
      }
      added.push(move(at, point.x, point.y, point.id))
      points.push(point)
    }
    points.sort((a, b) => a.t - b.t)
  }
  return [...list, ...added].sort(
    (a, b) => (a as { timestamp: number }).timestamp - (b as { timestamp: number }).timestamp,
  )
}

const consoleRecord = (t: number, level: string, payload: string[], trace: string[] = []) => ({
  type: 6,
  timestamp: t,
  data: { plugin: 'rrweb/console@1', payload: { level, trace, payload } },
})
const request = (
  t: number,
  method: string,
  url: string,
  status: number,
  duration: number,
  initiator: string,
  extra: Record<string, unknown> = {},
) =>
  bd(t + duration, {
    kind: 'request',
    method,
    url,
    status,
    start: t,
    duration,
    requestSize: 0,
    responseSize: 1200,
    initiator,
    detail: 'not-allowed',
    ...extra,
  })

/** The meta and the full snapshot of a page load, with its Benchdog meta event. */
const opening = (t: number, href: string, pageLoad: number, snapshot: Node) => [
  { type: 4, timestamp: t, data: { href, width: 1440, height: 900 } },
  { type: 2, timestamp: t, data: { node: snapshot, initialOffset: { top: 0, left: 0 } } },
  bd(t, {
    kind: 'meta',
    sessionId: HERO_SESSION,
    pageLoad,
    userAgent: HERO_USER_AGENT,
    release: '2026.12.4',
    viewport: { width: 1440, height: 900 },
    platformVersion: '15.1.0',
  }),
]

/**
 * The other traces of the hero replay, by row: the cart request, the click on the address, the
 * quote request, the Stripe token request (in the trace of the order), the 5 rage clicks and the
 * click on "Edit card". The demo keeps all of them but the last, to show an "Open trace" that is
 * off (FR-16).
 */
export const HERO_SIDE_TRACES = {
  cart: { traceId: '5af7651916cd43dd8448eb211c80319c', spanId: '1000000000000001' },
  address: { traceId: '6af7651916cd43dd8448eb211c80319c', spanId: '2000000000000001' },
  quote: { traceId: '7af7651916cd43dd8448eb211c80319c', spanId: '3000000000000001' },
  stripeSpan: '00f067aa0ba90202',
  editCard: { traceId: '9af7651916cd43dd8448eb211c80319c', spanId: '5000000000000001' },
} as const

/** The times of the 5 rage clicks on "Place order", in seconds of the hero replay. */
export const RAGE_CLICKS = [58.2, 58.55, 58.9, 59.25, 59.6] as const

/** The trace and the span of the rage click at `t` seconds. */
export function rageClickTrace(t: number): { traceId: string; spanId: string } {
  const n = String(Math.round(t * 10)).slice(-2)
  return { traceId: `8af7651916cd43dd8448eb211c8031${n}`, spanId: `40000000000000${n}` }
}

/** The trace ids of the hero replay: the failed order, and an order that works after it. */
export interface HeroTraces {
  /** The trace of the click on "Place order" at 00:53.0 and of the failed POST /orders. */
  trace: string
  clickSpan: string
  orderSpan: string
  /** The trace of a second order at 01:28.0 that works (the demo has it). */
  success?: { trace: string; clickSpan: string; orderSpan: string }
}

/** The rrweb and Benchdog events of the hero replay: 1 minute 42 seconds. */
export function heroReplayEvents(
  start = HERO_START,
  traces: HeroTraces = {
    trace: HERO_TRACE,
    clickSpan: HERO_CLICK_SPAN,
    orderSpan: HERO_ORDER_SPAN,
  },
): unknown[] {
  const n = heroPage()
  const s = (seconds: number) => start + Math.round(seconds * 1000)
  const order = { traceId: traces.trace, spanId: traces.orderSpan }
  const ok = traces.success
  const events: unknown[] = [
    ...opening(s(0), 'https://shop.example/checkout', 2, n.snapshot),
    request(s(0), 'GET', 'https://shop.example/checkout', 200, 184, 'document', {
      noTrace: 'the server sent no Server-Timing',
    }),
    request(s(0.2), 'GET', 'https://shop.example/assets/app-3f9a2c1d.js', 200, 96, 'script'),
    bd(s(0.4), {
      kind: 'navigation',
      url: 'https://shop.example/checkout',
      route: 'checkout.index',
    }),
    request(s(0.4), 'GET', 'https://shop.example/cart', 200, 88, 'fetch', HERO_SIDE_TRACES.cart),
    consoleRecord(
      s(0.5),
      'info',
      ['"[checkout] mounted"', '{"step":"address","items":3}'],
      ['https://shop.example/assets/app-3f9a2c1d.js:1:20431'],
    ),
    bd(s(0.6), {
      kind: 'flag',
      key: 'new-checkout',
      value: 'two-step',
      variation: 'two-step',
      experiment: 'Checkout steps',
    }),
    bd(s(0.7), { kind: 'flag', key: 'price-badges', value: 'true', variation: 'true' }),
    move(s(2), 300, 200, n.address),
    move(s(8.5), 420, 230, n.address),
    ...click(s(9.1), n.address, 430, 236),
    bd(s(9.1), {
      kind: 'interaction',
      action: 'click',
      selector: '[data-test-address]',
      ...HERO_SIDE_TRACES.address,
    }),
    move(s(17.5), 200, 330, n.card),
    {
      type: 3,
      timestamp: s(18.3),
      data: { source: 5, text: '****************', isChecked: false, id: n.card },
    },
    consoleRecord(
      s(18.4),
      'warn',
      ['"Stripe.js: card element is deprecated, use the payment element"'],
      ['https://js.stripe.com/v3/:1:1'],
    ),
    bd(s(21.0), { kind: 'state', machine: 'checkout', from: 'address', to: 'paying.card' }),
    request(
      s(21.2),
      'POST',
      'https://shop.example/checkout/quote',
      200,
      143,
      'fetch',
      HERO_SIDE_TRACES.quote,
    ),
    move(s(22), 260, 380, n.placeOrder),
    // 30 s with no user input: the player skips it.
    move(s(52), 330, 470, n.placeOrder),
    ...click(s(53.0), n.placeOrder, 346, 478),
    bd(s(53.0), {
      kind: 'interaction',
      action: 'click',
      selector: '[data-test-place-order]',
      traceId: traces.trace,
      spanId: traces.clickSpan,
    }),
    consoleRecord(
      s(53.1),
      'info',
      ['"[checkout] submit"', '{"total":128.4,"email":"[REDACTED]"}'],
      ['https://shop.example/assets/app-3f9a2c1d.js:1:22107'],
    ),
    request(s(55.0), 'POST', 'https://api.stripe.com/v1/tokens', 200, 320, 'xhr', {
      traceId: traces.trace,
      spanId: HERO_SIDE_TRACES.stripeSpan,
    }),
    request(s(55.1), 'POST', 'https://shop.example/orders', 402, 1290, 'fetch', order),
    bd(s(56.4), {
      kind: 'error',
      type: 'CardError',
      message: 'Your card was declined.',
      ...order,
    }),
    consoleRecord(
      s(56.4),
      'error',
      ['"Uncaught (in promise) CardError: Your card was declined."'],
      ['placeOrder (app/checkout/checkout.ts:88:11)'],
    ),
    bd(s(56.4), { kind: 'state', machine: 'checkout', from: 'paying.card', to: 'paying.failed' }),
    {
      type: 3,
      timestamp: s(56.5),
      data: {
        source: 0,
        texts: [{ id: n.alertText, value: stars('Your card was declined. Try again.') }],
        attributes: [{ id: n.alert, attributes: { hidden: null } }],
        removes: [],
        adds: [],
      },
    },
    ...RAGE_CLICKS.flatMap(t => click(s(t), n.placeOrder, 346, 478)),
    ...RAGE_CLICKS.map(t =>
      bd(s(t), {
        kind: 'interaction',
        action: 'click',
        selector: '[data-test-place-order]',
        ...rageClickTrace(t),
      }),
    ),
    bd(s(61.6), {
      kind: 'signal',
      signal: 'rage',
      selector: '[data-test-place-order]',
      count: 5,
      time: s(58.2),
    }),
    move(s(70), 520, 330, n.editCard),
    ...click(s(72.7), n.editCard, 530, 336),
    bd(s(72.7), {
      kind: 'interaction',
      action: 'click',
      selector: '[data-test-edit-card]',
      ...HERO_SIDE_TRACES.editCard,
    }),
    consoleRecord(
      s(72.8),
      'log',
      ['"[checkout] edit card"'],
      ['https://shop.example/assets/app-3f9a2c1d.js:1:22930'],
    ),
    move(s(80), 600, 120, n.editCard),
    ...(ok
      ? [
          move(s(86), 330, 470, n.placeOrder),
          ...click(s(88.0), n.placeOrder, 346, 478),
          bd(s(88.0), {
            kind: 'interaction',
            action: 'click',
            selector: '[data-test-place-order]',
            traceId: ok.trace,
            spanId: ok.clickSpan,
          }),
          request(s(88.018), 'POST', 'https://shop.example/orders', 201, 1290, 'fetch', {
            traceId: ok.trace,
            spanId: ok.orderSpan,
          }),
        ]
      : []),
    move(s(90), 640, 90, n.editCard),
    bd(s(95.0), { kind: 'navigation', url: 'https://shop.example/account/orders' }),
    {
      type: 4,
      timestamp: s(95.0),
      data: { href: 'https://shop.example/account/orders', width: 1440, height: 900 },
    },
    move(s(101.9), 660, 80, n.editCard),
    bd(s(102.0), { kind: 'stop', reason: 'stop' }),
  ]
  return withMousePaths(events)
}

/** A short page load of the session: a product page or the orders page. */
export function pageLoadEvents(
  start: number,
  href: string,
  pageLoad: number,
  title: string,
  /** A request of the page to its API, with its trace (FR-16). */
  api?: { url: string; traceId: string; spanId: string },
): unknown[] {
  ids = 0
  const body = el(
    'body',
    {},
    el('header', {}, txt('Alder Shop')),
    el(
      'main',
      {},
      el('h1', {}, txt(stars(title))),
      el('div', { class: 'card' }, txt(stars('Oak desk, 140 cm'))),
    ),
  )
  const snapshot = {
    type: 0,
    id: ++ids,
    childNodes: [
      { type: 1, name: 'html', publicId: '', systemId: '', id: ++ids },
      el(
        'html',
        {},
        el('head', {}, el('style', {}, { type: 3, textContent: STYLE, isStyle: true, id: ++ids })),
        body,
      ),
    ],
  }
  return [
    ...opening(start, href, pageLoad, snapshot),
    request(start, 'GET', href, 200, 160, 'document'),
    ...(api
      ? [
          request(start + 400, 'GET', api.url, 200, 120, 'fetch', {
            traceId: api.traceId,
            spanId: api.spanId,
          }),
        ]
      : []),
    move(start + 1500, 300, 200, body.id as number),
    move(start + 6000, 340, 260, body.id as number),
    bd(start + 8000, { kind: 'stop', reason: 'stop' }),
  ]
}

/**
 * A replay of `minutes` minutes with about `megabytes` MB of events, for the speed test of the
 * player (NFR-1): a full snapshot, then a mouse move and a DOM mutation each 100 ms.
 */
export function longReplayEvents(start: number, minutes = 10, megabytes = 5): unknown[] {
  const n = heroPage()
  const steps = minutes * 600
  const pad = 'x'.repeat(Math.max(0, Math.round((megabytes * 1024 * 1024) / steps) - 260))
  const events: unknown[] = [...opening(start, 'https://shop.example/checkout', 1, n.snapshot)]
  for (let i = 1; i <= steps; i++) {
    const t = start + i * 100
    events.push(move(t, 200 + (i % 400), 200 + (i % 300), n.placeOrder))
    events.push({
      type: 3,
      timestamp: t,
      data: {
        source: 0,
        texts: [{ id: n.alertText, value: `${i} ${pad}` }],
        attributes: [],
        removes: [],
        adds: [],
      },
    })
  }
  return events
}

/** The attributes of the chunks of a replay, besides its id, its seq and its counts. */
export interface ChunkAttributes {
  session: string
  user?: string
  anonymousId?: string
  page: number
  userAgent?: string
}

/**
 * The OTLP log records of a replay, as the SDK sends them: one chunk for each 5 s with events,
 * with the summary attributes of OBSERVE.md section 8.2. `skip` leaves out chunks (a data gap).
 */
export function replayRecords(
  replayId: string,
  events: unknown[],
  attrs: ChunkAttributes,
  skip: number[] = [],
): {
  timeUnixNano: string
  eventName: string
  body: { stringValue: string }
  attributes: { key: string; value: { stringValue: string } }[]
}[] {
  const list = events as ReplayEvent[]
  const start = list[0]?.timestamp ?? 0
  const windows: ReplayEvent[][] = []
  for (const e of list) (windows[Math.floor((e.timestamp - start) / 5000)] ??= []).push(e)
  // The SDK sends no empty chunk, so the seq numbers count the windows with events.
  return windows
    .filter(Boolean)
    .map((chunk, seq) => ({ chunk, seq }))
    .filter(c => !skip.includes(c.seq))
    .map(({ chunk, seq }) => {
      const sum = replayChunkSummary(chunk)
      const href = (chunk.find(e => e.type === 4)?.data as { href?: string } | undefined)?.href
      const attributes: Record<string, string> = {
        'benchdog.replay.id': replayId,
        'benchdog.replay.seq': String(seq),
        'session.id': attrs.session,
        ...(attrs.user ? { 'user.id': attrs.user } : {}),
        ...(attrs.anonymousId ? { 'benchdog.anonymous_id': attrs.anonymousId } : {}),
        'benchdog.replay.page': String(attrs.page),
        'benchdog.replay.errors': String(sum.errors),
        'benchdog.replay.failed_requests': String(sum.failedRequests),
        'benchdog.replay.rage_clicks': String(sum.rageClicks),
        'benchdog.replay.dead_clicks': String(sum.deadClicks),
        'benchdog.replay.console_errors': String(sum.consoleErrors),
        'benchdog.replay.active_ms': String(sum.activeMs),
        ...(seq === 0
          ? {
              'benchdog.replay.url': href ?? '',
              'user_agent.original': attrs.userAgent ?? HERO_USER_AGENT,
            }
          : {}),
      }
      return {
        timeUnixNano: `${BigInt(chunk.at(-1)!.timestamp) * 1_000_000n}`,
        eventName: 'benchdog.replay',
        body: { stringValue: JSON.stringify(chunk) },
        attributes: Object.entries(attributes).map(([key, value]) => ({
          key,
          value: { stringValue: value },
        })),
      }
    })
}
