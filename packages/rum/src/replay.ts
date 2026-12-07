import {
  BENCHDOG_EVENT_TAG,
  CAPTURE_LIMITS,
  CONSOLE_PLUGIN,
  captureHeaders,
  captureRules,
  cutText,
  frustrationSignals,
  networkAllowed,
  redact,
  replayChunkSummary,
  replayMasked,
  replaySampled,
} from '@benchdog-ts/core'
import type {
  BenchdogEvent,
  CaptureRules,
  FrustrationSignal,
  ObserveRules,
  ReplayElement,
  ReplayEvent,
  RequestInitiator,
  SignalInput,
} from '@benchdog-ts/core'

import { elementName } from './element.js'
import { serverTrace } from './index.js'
import type { Rum, RumRequest, RumSignal } from './index.js'

/** The options of rrweb's `record` that the replay sets. */
export interface RecordOptions {
  emit(event: unknown): void
  maskAllInputs: boolean
  maskTextSelector: string
  maskTextFn(text: string, element: HTMLElement | null): string
  maskInputFn(text: string, element: HTMLElement): string
  /** The rrweb record plugins: the console plugin when the capture rules record a level. */
  plugins?: unknown[]
}

/** rrweb's `record`, or a fake for tests. It gives the function that stops the recording. */
export type RecordFn = ((options: RecordOptions) => (() => void) | undefined) & {
  /** Writes a custom event into the stream (rrweb `record.addCustomEvent`). */
  addCustomEvent?: (tag: string, payload: unknown) => void
}

/** The options of the rrweb console plugin that the replay sets. */
export interface ConsolePluginOptions {
  level: string[]
  lengthThreshold: number
  stringifyOptions: { stringLengthLimit: number; numOfKeysLimit: number; depthOfLimit: number }
}

/** Options for {@link startReplay}. */
export interface ReplayOptions {
  /** The unmask list (OBSERVE.md section 5): `rules.unmask` of the client payload. */
  unmask?: string[]
  /** The capture rules (OBSERVE.md section 5.3): `rules.capture` of the client payload. */
  capture?: CaptureRules
  /** The redaction rules for console text, URLs, headers and bodies. Default: the RUM rules. */
  rules?: ObserveRules
  /** The share of sessions (or page loads) to record, from 0 to 1. Default 0.1. */
  sampleRate?: number
  /**
   * `session` (default): one decision for each session, from `bucket(session.id)`, so all the
   * page loads of a sampled session record. `page`: one random decision for each page load.
   */
  sampleBy?: 'session' | 'page'
  /** Detect rage, dead and error clicks (OBSERVE.md section 8.3). Default `true`. */
  signals?: boolean
  /** Send a chunk this often. Default 5000. */
  chunkMs?: number
  /** rrweb's `record`. Default: `@rrweb/record`, which loads only now (it is not in the RUM budget). */
  record?: RecordFn
  /** The rrweb console plugin. Default: `@rrweb/rrweb-plugin-console-record`, loaded only now. */
  consolePlugin?: (options: ConsolePluginOptions) => unknown
  /** A number from 0 to 1, for the sample by page. Default `Math.random`. */
  random?: () => number
  /** The id of the replay. Default: 16 random bytes as hex. */
  id?: string
  /** The clock. Default `Date.now`. */
  now?: () => number
  /**
   * The Resource Timing entries of other resources, and the navigation entry of the document.
   * Default: a `PerformanceObserver`.
   */
  observeResources?: (report: (entries: PerformanceResourceTiming[]) => void) => () => void
}

/** A session replay that records. */
export interface Replay {
  readonly id: string
  /** The page load number of this replay in its session, from 1. */
  readonly pageLoad: number
  /** Sends the events that are not sent yet. */
  flush(): void
  /** Stops the recording, and sends the last events. */
  stop(): void
}

/** The elements from the root to `element`, for `replayMasked`. */
export function elementPath(element: Element | null): ReplayElement[] {
  const path: ReplayElement[] = []
  for (let e = element; e; e = e.parentElement) {
    const attrs: Record<string, string> = {}
    for (const a of e.attributes) attrs[a.name] = a.value
    path.unshift({ tag: e.tagName.toLowerCase(), attrs })
  }
  return path
}

const hide = (text: string) => text.replace(/\S/g, '*')

/**
 * The rrweb options that mask all text and all input values, except in the elements that the
 * unmask list or `data-benchdog-unmask` shows (OBSERVE.md section 5.2). rrweb sends each text
 * node and each input value through the functions, so the rule of the spec decides.
 */
export function maskOptions(unmask: string[]): Omit<RecordOptions, 'emit' | 'plugins'> {
  const masked = (element: Element | null) => replayMasked(unmask, elementPath(element))
  return {
    maskAllInputs: true,
    maskTextSelector: '*',
    maskTextFn: (text, element) => (masked(element) ? hide(text) : text),
    maskInputFn: (text, element) => (masked(element) ? hide(text) : text),
  }
}

const randomId = () =>
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), b =>
    b.toString(16).padStart(2, '0'),
  ).join('')

/** The elements that a dead click can be on (OBSERVE.md section 8.3). */
const CONTROL = 'a, button, input[type=submit], input[type=button], [role=button]'

/**
 * Detects rage, dead and error clicks with the rules of OBSERVE.md section 8.3. It keeps the
 * inputs of the last 10 s, and reports each signal one time, when it can no longer change.
 */
export class SignalDetector {
  private inputs: SignalInput[] = []
  private readonly seen = new Set<string>()

  constructor(private readonly report: (signal: FrustrationSignal) => void) {}

  click(time: number, target: Element | null): void {
    this.inputs.push({
      kind: 'click',
      time,
      selector: elementName(target),
      control: Boolean(target?.closest?.(CONTROL)),
      ignored: Boolean(target?.closest?.('[data-benchdog-ignore-clicks]')),
    })
  }

  /** A DOM mutation, a scroll or a navigation. */
  change(time: number): void {
    const last = this.inputs.at(-1)
    if (last?.kind === 'change' && last.time === time) return
    this.inputs.push({ kind: 'change', time })
  }

  error(time: number): void {
    this.inputs.push({ kind: 'error', time })
  }

  /** Reports the signals that are final at `now`. */
  check(now: number): void {
    for (const s of frustrationSignals(this.inputs, now)) {
      const wait = s.signal === 'rage' ? 2000 : s.signal === 'error' ? 1000 : 0
      const key = `${s.signal} ${s.time} ${s.selector}`
      if (now - s.time <= wait || this.seen.has(key)) continue
      this.seen.add(key)
      this.report(s)
    }
    this.inputs = this.inputs.filter(i => now - i.time < 10_000)
  }
}

/** The key of the page load counter of a session in `localStorage`. */
const PAGE_KEY = 'benchdog.replay.page'

/** The page load number of this page in the session: 1 for the first. */
function nextPageLoad(session: string): number {
  try {
    const store = globalThis.localStorage
    const saved = JSON.parse(store.getItem(PAGE_KEY) ?? '{}') as { s?: string; n?: number }
    const n = saved.s === session ? (saved.n ?? 0) + 1 : 1
    store.setItem(PAGE_KEY, JSON.stringify({ s: session, n }))
    return n
  } catch {
    return 1
  }
}

/** The text of a request or response body for the event: text, or its type and size. */
async function bodyText(body: unknown): Promise<string | undefined> {
  if (body === undefined || body === null) return undefined
  if (typeof body === 'string') return body
  if (body instanceof URLSearchParams) return body.toString()
  const size =
    (body as { size?: number; byteLength?: number }).size ??
    (body as { byteLength?: number }).byteLength
  const type = (body as object).constructor?.name ?? 'Body'
  return `[${type} ${size ?? '?'} bytes]`
}

/**
 * Starts a session replay of the page with rrweb, when the user consents to replay and the
 * session (or the page load) is in the sample. Else it gives `null` and loads nothing. The chunks
 * go out through the RUM core, and the spans and errors of the page carry the replay id.
 *
 * The replay also writes Benchdog events into the stream (OBSERVE.md section 8.2): the console
 * (with the rrweb console plugin), the requests, the navigations, the state changes, the flag
 * checks, the errors, the frustration signals and the visibility of the tab.
 */
export async function startReplay(rum: Rum, options: ReplayOptions = {}): Promise<Replay | null> {
  if (rum.decision('replay') !== 'full') return null
  const rate = options.sampleRate ?? 0.1
  const session = rum.session()
  const byPage = (options.sampleBy ?? 'session') === 'page' || !session
  if (byPage ? (options.random ?? Math.random)() >= rate : !replaySampled(session, rate)) {
    return null
  }
  const capture = captureRules(options.capture)
  const rules = options.rules ?? rum.rules
  const now = options.now ?? Date.now
  const record: RecordFn =
    options.record ?? ((await import('@rrweb/record')).record as unknown as RecordFn)
  const consolePlugin =
    capture.console.length === 0
      ? undefined
      : (options.consolePlugin ??
        ((await import('@rrweb/rrweb-plugin-console-record')).getRecordConsolePlugin as (
          o: ConsolePluginOptions,
        ) => unknown))
  // The user agent freezes the OS version (macOS 10.15), so the meta event has the client hint.
  const hints = await (
    globalThis.navigator as {
      userAgentData?: { getHighEntropyValues?(h: string[]): Promise<{ platformVersion?: string }> }
    }
  )?.userAgentData
    ?.getHighEntropyValues?.(['platformVersion'])
    .catch(() => undefined)
  const id = options.id ?? randomId()
  const pageLoad = session ? nextPageLoad(session) : 1
  const win = globalThis as typeof globalThis & Window

  // The events in order. A console record or a request waits for the async redaction: it is a
  // promise until then, and a flush sends only the events before the first promise.
  const events: unknown[] = []
  let seq = 0
  let consoleCount = 0
  let consoleDropped = 0
  let stopRecord: (() => void) | undefined
  const cleanups: (() => void)[] = []

  const push = (event: unknown) => {
    events.push(event)
    if (!(event instanceof Promise)) return
    const settle = (value?: unknown) => {
      const at = events.indexOf(event)
      if (at < 0) return
      if (value === undefined) events.splice(at, 1)
      else events[at] = value
    }
    void (event as Promise<unknown>).then(settle, () => settle())
  }

  const write = (payload: BenchdogEvent, time = now()) =>
    push({ type: 5, timestamp: time, data: { tag: BENCHDOG_EVENT_TAG, payload } })

  /** Redacts a text with the rules: as JSON when it is JSON, so the key rules apply too. */
  const clean = async (text: string, max: number): Promise<string> => {
    let value: unknown = text
    let json = false
    try {
      value = JSON.parse(text)
      json = true
    } catch {
      // Not JSON: redact it as text.
    }
    const out = (await redact({ v: value }, rules)).v
    return cutText(json ? JSON.stringify(out ?? null) : typeof out === 'string' ? out : '', max)
  }

  /** The URL with each query value redacted, as the rules say. */
  const cleanUrl = async (href: string): Promise<string> => {
    const url = new URL(href, win.location?.origin ?? 'http://localhost')
    if (!url.search) return url.href
    const query = Object.fromEntries(url.searchParams)
    const out = await redact(query, rules)
    url.search = new URLSearchParams(
      Object.entries(out).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]),
    ).toString()
    return url.href
  }

  const onConsole = (event: {
    type: number
    timestamp: number
    data: { plugin: string; payload: { level: string; payload: string[]; trace: string[] } }
  }) => {
    consoleCount++
    if (consoleCount > CAPTURE_LIMITS.consoleRecords) {
      consoleDropped++
      return
    }
    const { payload } = event.data
    push(
      Promise.all(payload.payload.map(arg => clean(arg, CAPTURE_LIMITS.consoleArgument))).then(
        args => ({ ...event, data: { ...event.data, payload: { ...payload, payload: args } } }),
      ),
    )
  }

  const request = async (r: RumRequest): Promise<BenchdogEvent> => {
    const url = await cleanUrl(r.url)
    const allowed = networkAllowed(capture.networkAllow, r.url)
    const event: BenchdogEvent = {
      kind: 'request',
      method: r.method,
      url,
      status: r.status,
      start: r.start,
      duration: r.duration,
      requestSize: r.requestSize,
      responseSize: r.responseSize,
      initiator: r.initiator,
      ...(r.traceId ? { traceId: r.traceId, spanId: r.spanId } : {}),
      detail: allowed ? 'recorded' : 'not-allowed',
    }
    if (!allowed || event.kind !== 'request') return event
    const headers = async (h: Record<string, string>) =>
      Object.fromEntries(
        await Promise.all(
          Object.entries(captureHeaders(capture, h)).map(
            async ([k, v]) => [k, await clean(v, CAPTURE_LIMITS.body)] as const,
          ),
        ),
      )
    event.requestHeaders = await headers(r.requestHeaders ?? {})
    event.responseHeaders = await headers(r.responseHeaders ?? {})
    if (capture.bodies) {
      const req = await bodyText(r.requestBody)
      const res = r.responseBody ? await r.responseBody().catch(() => undefined) : undefined
      if (req !== undefined) event.requestBody = await clean(req, CAPTURE_LIMITS.body)
      if (res !== undefined) event.responseBody = await clean(res, CAPTURE_LIMITS.body)
    }
    return event
  }

  const detector =
    options.signals === false
      ? null
      : new SignalDetector(s =>
          write(
            {
              kind: 'signal',
              signal: s.signal,
              selector: s.selector,
              count: s.count,
              time: s.time,
            },
            s.time,
          ),
        )

  const onSignal = (signal: RumSignal) => {
    const time = now()
    switch (signal.kind) {
      case 'request':
        push(
          request(signal).then(payload => ({
            type: 5,
            timestamp: signal.start + signal.duration,
            data: { tag: BENCHDOG_EVENT_TAG, payload },
          })),
        )
        return
      case 'error':
        detector?.error(time)
        push(
          clean(signal.message, CAPTURE_LIMITS.consoleArgument).then(message => ({
            type: 5,
            timestamp: time,
            data: {
              tag: BENCHDOG_EVENT_TAG,
              payload: { ...signal, message } satisfies BenchdogEvent,
            },
          })),
        )
        return
      case 'navigation':
        detector?.change(time)
        push(
          cleanUrl(signal.url).then(url => ({
            type: 5,
            timestamp: time,
            data: { tag: BENCHDOG_EVENT_TAG, payload: { ...signal, url } satisfies BenchdogEvent },
          })),
        )
        return
      default:
        write(signal, time)
    }
  }

  const stop = () => {
    clearInterval(timer)
    for (const cleanup of cleanups.splice(0)) cleanup()
    stopRecord?.()
    stopRecord = undefined
    rum.setReplay(null)
  }

  /** The events before the first promise, and the summary attributes of their chunk. */
  const take = (): unknown[] => {
    let n = events.findIndex(e => e instanceof Promise)
    if (n < 0) n = events.length
    return events.splice(0, n)
  }

  const send = (list: unknown[]) => {
    const body = JSON.stringify(list)
    const summary = replayChunkSummary(list as ReplayEvent[])
    rum.replayChunk(id, seq, list, {
      'benchdog.replay.page': pageLoad,
      ...(seq === 0
        ? {
            'benchdog.replay.url': rum.pageUrl(),
            'user_agent.original': win.navigator?.userAgent ?? '',
          }
        : {}),
      'benchdog.replay.errors': summary.errors,
      'benchdog.replay.failed_requests': summary.failedRequests,
      'benchdog.replay.rage_clicks': summary.rageClicks,
      'benchdog.replay.dead_clicks': summary.deadClicks,
      'benchdog.replay.console_errors': summary.consoleErrors,
      'benchdog.replay.active_ms': summary.activeMs,
      'benchdog.replay.bytes': new TextEncoder().encode(body).length,
      'benchdog.replay.console_dropped': consoleDropped,
    })
    seq++
  }

  const flush = (final = false) => {
    // A user can take back replay consent. Then the events that are not sent go away, and one
    // last chunk says why the recording stopped.
    if (rum.decision('replay') !== 'full') {
      events.length = 0
      rum.replayStop(id, seq, {
        type: 5,
        timestamp: now(),
        data: { tag: BENCHDOG_EVENT_TAG, payload: { kind: 'stop', reason: 'consent' } },
      })
      seq++
      stop()
      return
    }
    detector?.check(now())
    if (final) {
      if (consoleDropped) write({ kind: 'console-dropped', count: consoleDropped })
      write({ kind: 'stop', reason: 'stop' })
    }
    const list = take()
    if (list.length) send(list)
  }
  const onHide = () => {
    flush()
    rum.flush()
  }

  rum.setReplay(id)
  stopRecord = record({
    emit: event => {
      const e = event as { type: number; data?: { plugin?: string } }
      if (e.type === 6 && e.data?.plugin === CONSOLE_PLUGIN)
        onConsole(event as Parameters<typeof onConsole>[0])
      else push(event)
    },
    ...maskOptions(options.unmask ?? []),
    ...(consolePlugin
      ? {
          plugins: [
            consolePlugin({
              level: capture.console,
              // The replay counts the records itself, to send the count of the others.
              lengthThreshold: Number.MAX_SAFE_INTEGER,
              stringifyOptions: {
                stringLengthLimit: CAPTURE_LIMITS.consoleArgument,
                numOfKeysLimit: CAPTURE_LIMITS.consoleKeys,
                depthOfLimit: CAPTURE_LIMITS.consoleDepth,
              },
            }),
          ],
        }
      : {}),
  })
  write({
    kind: 'meta',
    sessionId: session,
    pageLoad,
    userAgent: win.navigator?.userAgent ?? '',
    ...(rum.release ? { release: rum.release } : {}),
    ...(win.innerWidth ? { viewport: { width: win.innerWidth, height: win.innerHeight } } : {}),
    ...(hints?.platformVersion ? { platformVersion: hints.platformVersion } : {}),
  })
  cleanups.push(
    rum.listen(
      onSignal,
      url =>
        networkAllowed(capture.networkAllow, url) && (capture.bodies || capture.headers.length > 0),
    ),
  )

  // Clicks, changes and the tab, for the signals and the visibility events.
  const onClick = (event: Event) => detector?.click(now(), event.target as Element | null)
  const onScroll = () => detector?.change(now())
  const onVisibility = () =>
    write({ kind: 'visibility', hidden: win.document?.visibilityState === 'hidden' })
  win.addEventListener?.('click', onClick, true)
  win.addEventListener?.('scroll', onScroll, true)
  win.document?.addEventListener?.('visibilitychange', onVisibility)
  cleanups.push(() => {
    win.removeEventListener?.('click', onClick, true)
    win.removeEventListener?.('scroll', onScroll, true)
    win.document?.removeEventListener?.('visibilitychange', onVisibility)
  })
  if (detector && typeof MutationObserver !== 'undefined' && win.document) {
    const mutations = new MutationObserver(() => detector.change(now()))
    mutations.observe(win.document, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    })
    cleanups.push(() => mutations.disconnect())
  }

  // The document (its navigation entry) and other resources (scripts, CSS, images), from
  // Resource Timing.
  const observeResources =
    options.observeResources ??
    ((report: (entries: PerformanceResourceTiming[]) => void) => {
      try {
        const observer = new PerformanceObserver(list =>
          report(list.getEntries() as PerformanceResourceTiming[]),
        )
        observer.observe({ type: 'resource', buffered: true })
        observer.observe({ type: 'navigation', buffered: true })
        return () => observer.disconnect()
      } catch {
        return () => undefined
      }
    })
  const INITIATORS: Record<string, RequestInitiator> = {
    navigation: 'document',
    script: 'script',
    link: 'css',
    css: 'css',
    img: 'img',
    image: 'img',
  }
  cleanups.push(
    observeResources(entries => {
      for (const e of entries) {
        if (e.initiatorType === 'fetch' || e.initiatorType === 'xmlhttprequest') continue
        if (rum.isCollector(e.name)) continue
        const start = performance.timeOrigin + e.startTime
        // The document has the trace of its Server-Timing traceparent, or the reason (FR-8).
        const isDocument = e.initiatorType === 'navigation'
        const trace = isDocument ? serverTrace(e) : undefined
        push(
          cleanUrl(e.name).then(url => ({
            type: 5,
            timestamp: Math.round(start + e.duration),
            data: {
              tag: BENCHDOG_EVENT_TAG,
              payload: {
                kind: 'request',
                method: 'GET',
                url,
                status: (e as { responseStatus?: number }).responseStatus || 200,
                start: Math.round(start),
                duration: Math.round(e.duration),
                requestSize: 0,
                responseSize: e.encodedBodySize ?? 0,
                initiator: INITIATORS[e.initiatorType] ?? 'other',
                detail: 'not-allowed',
                ...(trace ?? (isDocument ? { noTrace: 'the server sent no Server-Timing' } : {})),
              } satisfies BenchdogEvent,
            },
          })),
        )
      }
    }),
  )

  const timer = setInterval(() => flush(), options.chunkMs ?? 5000)
  globalThis.addEventListener?.('pagehide', onHide)
  cleanups.push(() => globalThis.removeEventListener?.('pagehide', onHide))
  return {
    id,
    pageLoad,
    flush: () => flush(),
    stop() {
      flush(true)
      stop()
    },
  }
}
