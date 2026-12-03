import { createTracker, fingerprint, otlpAttributes, redact } from '@benchdog-ts/core'
import type { EventRecord, EventsFile, IssueFrame, ObserveRules, Tracker } from '@benchdog-ts/core'
import type { Consent } from '@benchdog-ts/client'

/** Options for {@link createRum}. */
export interface RumOptions {
  /** The OTLP/HTTP base URL of the Collector, for example `https://otel.shop.example`. */
  endpoint: string
  /** `service.name` of the records. */
  service: string
  /** `deployment.environment.name`: the Benchdog environment. */
  environment: string
  /** `service.version`: the release, for source maps and regressions. */
  release?: string
  /** The consent service. Without it, each record goes out in full. */
  consent?: Consent
  /** Origins (or patterns) that get `traceparent`, besides the page origin. */
  propagate?: (string | RegExp)[]
  /** The Observe rules: the core redacts error messages and event properties. */
  rules?: ObserveRules
  /** The events file: `track()` checks each event. */
  schema?: EventsFile
  /** Send a batch this often. `0` sends only on `flush()` and when the page hides. Default 5000. */
  flushIntervalMs?: number
  /** Sends one OTLP JSON body. Default: `sendBeacon` when the page hides, else `fetch`. */
  transport?: (path: '/v1/traces' | '/v1/logs', body: string) => void
  /** Random hex of `bytes` bytes. Default: `crypto.getRandomValues`. */
  random?: (bytes: number) => string
  /** Observes performance entries. Default: `PerformanceObserver` (buffered). */
  observe?: (type: string, report: (entries: Record<string, number>[]) => void) => void
}

/** The RUM core of a page. */
export interface Rum {
  /** Checks, redacts and sends one typed event (with consent). */
  track(
    name: string,
    properties?: Record<string, unknown>,
  ): Promise<'sent' | 'rejected' | 'dropped'>
  /** Sends an error that the app caught. */
  error(error: unknown): void
  /** Adds a breadcrumb. The next errors carry the last 30. */
  breadcrumb(message: string): void
  /** The tracker of `track()`, for `createExposureLogger`. */
  readonly tracker: Tracker
  /** Sends the records now. */
  flush(): void
  /**
   * Starts a route span (a child of the interaction, if there is one), and sends a page view.
   * The router calls it when a transition starts. Call the result when the transition ends.
   */
  route(to: string, from?: string): () => void
  /** Adds the variation of a flag check to the active span: `feature_flag.<key>`. */
  flagChecked(key: string, variation: string | null): void
  /** Adds a breadcrumb for each state change of a Switchyard machine (an interpreter). */
  watchMachine(
    name: string,
    machine: {
      configuration: string[]
      subscribe(listener: (m: { configuration: string[] }) => void): () => void
    },
  ): () => void
  /** What consent lets through for one kind of record (`full`, `anonymous` or `drop`). */
  decision(kind: string): 'full' | 'anonymous' | 'drop'
  /**
   * Sets the session replay of the page (`@benchdog-ts/rum/replay` calls it). The new spans and
   * errors then carry `benchdog.replay.id`, and the Collector keeps their traces.
   */
  setReplay(id: string | null): void
  /** Sends one chunk of rrweb events of a replay (with replay consent). */
  replayChunk(id: string, seq: number, events: unknown[]): void
  /** Waits for the error reports that are not done (the fingerprint is async). For tests. */
  settled(): Promise<void>
  /** Removes the instrumentation. */
  stop(): void
}

interface Span {
  traceId: string
  spanId: string
  parentSpanId?: string
  name: string
  kind: number
  start: number
  end?: number
  attributes: Record<string, unknown>
  error?: boolean
  children: number
}

type Log = Record<string, unknown>

const KIND_INTERNAL = 1
const KIND_CLIENT = 3
const ns = (ms: number) => `${BigInt(Math.round(ms * 1000)) * 1000n}`

const defaultRandom = (bytes: number) =>
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(bytes)), b =>
    b.toString(16).padStart(2, '0'),
  ).join('')

/** The name of an element for an interaction span: its Harnessed selector if it has one. */
export function elementName(target: Element | null): string {
  for (let e = target; e; e = e.parentElement) {
    const test = [...e.attributes].find(a => a.name.startsWith('data-test-'))
    if (test) return `[${test.name}${test.value ? `="${test.value}"` : ''}]`
  }
  if (!target) return 'unknown'
  const tag = target.tagName.toLowerCase()
  // The text can hold personal data, so only the label or the id names the element.
  const labelled = target.getAttribute('aria-label')
  return labelled ? `${tag} "${labelled}"` : target.id ? `${tag}#${target.id}` : tag
}

/** The frames of a V8 or Firefox stack, innermost first. */
export function parseStack(stack: string, origin: string): IssueFrame[] {
  const frames: IssueFrame[] = []
  for (const line of stack.split('\n')) {
    const m =
      /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(line) ??
      /^(.*?)@(.+?):(\d+):(\d+)$/.exec(line)
    if (!m) continue
    const file = m[2]!
    frames.push({
      ...(m[1] ? { function: m[1] } : {}),
      file,
      line: Number(m[3]),
      column: Number(m[4]),
      inApp:
        !file.includes('/node_modules/') && (file.startsWith(origin) || !/^[a-z]+:\/\//.test(file)),
    })
  }
  return frames
}

/**
 * Starts the RUM core: page views, errors, web vitals, fetch and XHR spans, interaction spans,
 * breadcrumbs and typed events. It sends OTLP/HTTP JSON to the Collector, and applies consent
 * (OBSERVE.md section 3) and the redaction rules (section 4) before a record leaves the page.
 */
export function createRum(options: RumOptions): Rum {
  const win = globalThis as typeof globalThis & Window
  const random = options.random ?? defaultRandom
  const endpoint = options.endpoint.replace(/\/$/, '')
  const origin = win.location?.origin ?? ''
  const originalFetch = win.fetch?.bind(win)
  const resource = {
    attributes: otlpAttributes({
      'service.name': options.service,
      'deployment.environment.name': options.environment,
      ...(options.release ? { 'service.version': options.release } : {}),
      'telemetry.sdk.name': 'benchdog-rum',
    }),
  }
  const send =
    options.transport ??
    ((path: string, body: string) => {
      if (hiding && win.navigator?.sendBeacon) {
        win.navigator.sendBeacon(
          `${endpoint}${path}`,
          new Blob([body], { type: 'application/json' }),
        )
      } else {
        void originalFetch?.(`${endpoint}${path}`, {
          method: 'POST',
          keepalive: true,
          headers: { 'content-type': 'application/json' },
          body,
        }).catch(() => undefined)
      }
    })

  let hiding = false
  const pending = new Set<Promise<void>>()
  const spans: Span[] = []
  const logs: Log[] = []
  const crumbs: string[] = []
  const cleanups: (() => void)[] = []
  let interaction: Span | undefined
  let routeSpan: Span | undefined
  let interactionTimer: ReturnType<typeof setTimeout> | undefined
  let replayId: string | null = null
  const replayAttributes = (): Record<string, unknown> =>
    replayId ? { 'benchdog.replay': true, 'benchdog.replay.id': replayId } : {}

  /** What consent lets through for a kind, and the ids for a `full` record. */
  const gate = (kind: string): Record<string, string> | null => {
    const decision = options.consent?.decision(kind) ?? 'full'
    if (decision === 'drop') return null
    if (decision === 'anonymous') return {}
    const id = options.consent?.identity()
    return {
      ...(id?.actor ? { 'user.id': id.actor } : {}),
      ...(id?.anonymousId ? { 'benchdog.anonymous_id': id.anonymousId } : {}),
      ...(id?.session ? { 'session.id': id.session } : {}),
    }
  }

  const log = (kind: string, attributes: Record<string, unknown>, extra: Log = {}) => {
    const ids = gate(kind)
    if (!ids) return
    logs.push({
      timeUnixNano: ns(Date.now()),
      ...extra,
      attributes: otlpAttributes({ 'benchdog.kind': kind, ...attributes, ...ids }),
    })
  }

  const breadcrumb = (message: string) => {
    crumbs.push(message)
    if (crumbs.length > 30) crumbs.shift()
  }

  /** The span that new spans are children of: the route span, else the interaction. */
  const active = () => routeSpan ?? interaction

  const startSpan = (
    name: string,
    kind: number,
    attributes: Record<string, unknown>,
    parent = active(),
  ): Span => {
    const span: Span = {
      traceId: parent?.traceId ?? random(16),
      spanId: random(8),
      ...(parent ? { parentSpanId: parent.spanId } : {}),
      name,
      kind,
      start: Date.now(),
      attributes: { ...attributes, ...replayAttributes() },
      children: 0,
    }
    if (parent) parent.children++
    return span
  }

  const endSpan = (span: Span) => {
    span.end = Date.now()
    if (gate('span')) spans.push(span)
    for (const open of [routeSpan, interaction]) {
      if (open && span.parentSpanId === open.spanId) open.children--
    }
  }

  const endInteraction = () => {
    if (interaction) endSpan(interaction)
    interaction = undefined
    clearTimeout(interactionTimer)
  }

  // ---- Interactions ----
  const onInteraction = (event: Event) => {
    // A click on a submit button also submits its form: that is the same action.
    if (event.type === 'submit' && interaction && Date.now() - interaction.start < 1000) return
    endInteraction()
    const name = `${event.type} ${elementName(event.target as Element | null)}`
    breadcrumb(name)
    interaction = startSpan(name, KIND_INTERNAL, {})
    // The interaction ends one second later, after its last child, or at the next one.
    const check = () => {
      if (interaction && interaction.children > 0) interactionTimer = setTimeout(check, 250)
      else endInteraction()
    }
    interactionTimer = setTimeout(check, 1000)
  }
  for (const type of ['click', 'submit']) {
    win.addEventListener?.(type, onInteraction, true)
    cleanups.push(() => win.removeEventListener?.(type, onInteraction, true))
  }

  // ---- Fetch and XHR ----
  const allowed = (url: URL) =>
    url.origin === origin ||
    (options.propagate ?? []).some(p =>
      typeof p === 'string' ? p === url.origin : p.test(url.href),
    )

  const spanFor = (method: string, href: string) => {
    const url = new URL(href, origin || 'http://localhost')
    const same = url.origin === origin
    return {
      url,
      span: startSpan(`${method} ${same ? url.pathname : url.host}`, KIND_CLIENT, {
        'http.request.method': method,
        'url.full': `${url.origin}${url.pathname}`,
        ...(same ? {} : { 'server.address': url.host }),
      }),
    }
  }

  const finish = (span: Span, status: number) => {
    if (status) span.attributes['http.response.status_code'] = status
    span.error = !status || status >= 500
    breadcrumb(`${span.name} ${status || 'failed'}`)
    endSpan(span)
  }

  if (originalFetch) {
    const wrapped = (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : undefined
      const method = (init?.method ?? request?.method ?? 'GET').toUpperCase()
      const href = request ? request.url : String(input)
      if (href.startsWith(endpoint)) return originalFetch(input, init)
      const { url, span } = spanFor(method, href)
      const headers = new Headers(init?.headers ?? request?.headers)
      if (allowed(url)) headers.set('traceparent', `00-${span.traceId}-${span.spanId}-01`)
      return originalFetch(input, { ...init, headers }).then(
        response => {
          finish(span, response.status)
          return response
        },
        (error: unknown) => {
          finish(span, 0)
          throw error
        },
      )
    }
    win.fetch = wrapped as typeof fetch
    cleanups.push(() => {
      win.fetch = originalFetch
    })
  }

  const XHR = win.XMLHttpRequest?.prototype
  if (XHR) {
    const { open, send: xhrSend } = XHR
    const calls = new WeakMap<XMLHttpRequest, { method: string; href: string }>()
    XHR.open = function (
      this: XMLHttpRequest,
      method: string,
      url: string | URL,
      ...rest: unknown[]
    ) {
      calls.set(this, { method: method.toUpperCase(), href: String(url) })
      return (open as (...a: unknown[]) => void).call(this, method, url, ...rest)
    } as typeof XHR.open
    XHR.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
      const call = calls.get(this)
      if (call && !call.href.startsWith(endpoint)) {
        const { url, span } = spanFor(call.method, call.href)
        if (allowed(url))
          this.setRequestHeader('traceparent', `00-${span.traceId}-${span.spanId}-01`)
        this.addEventListener('loadend', () => finish(span, this.status))
      }
      return xhrSend.call(this, body)
    }
    cleanups.push(() => {
      XHR.open = open
      XHR.send = xhrSend
    })
  }

  // ---- Errors ----
  const report = (error: unknown) => {
    const e = error instanceof Error ? error : new Error(String(error))
    const frames = parseStack(e.stack ?? '', origin)
    const current = active()
    const trace = current ? { traceId: current.traceId, spanId: current.spanId } : {}
    const done: Promise<void> = Promise.all([
      redact({ message: e.message, stack: e.stack ?? '' }, options.rules ?? {}),
      fingerprint({ type: e.name, message: e.message, frames }),
    ]).then(([clean, print]) =>
      log(
        'error',
        {
          'exception.type': e.name,
          'exception.message': clean.message,
          'exception.stacktrace': clean.stack,
          'benchdog.fingerprint': print,
          'benchdog.breadcrumbs': JSON.stringify(crumbs),
          'url.path': win.location?.pathname ?? '',
          ...(replayId ? { 'benchdog.replay.id': replayId } : {}),
        },
        { severityText: 'ERROR', severityNumber: 17, ...trace },
      ),
    )
    pending.add(done)
    void done.finally(() => pending.delete(done))
  }
  const onError = (event: ErrorEvent) => report(event.error ?? event.message)
  const onRejection = (event: PromiseRejectionEvent) => report(event.reason)
  win.addEventListener?.('error', onError)
  win.addEventListener?.('unhandledrejection', onRejection)
  cleanups.push(() => {
    win.removeEventListener?.('error', onError)
    win.removeEventListener?.('unhandledrejection', onRejection)
  })

  // ---- Web vitals ----
  const vitals: Record<string, number> = {}
  const observe =
    options.observe ??
    ((type, callback) => {
      try {
        const observer = new PerformanceObserver(list =>
          callback(list.getEntries() as unknown as Record<string, number>[]),
        )
        observer.observe({ type, buffered: true })
        cleanups.push(() => observer.disconnect())
      } catch {
        // The browser does not have this entry type.
      }
    })
  observe('largest-contentful-paint', entries => {
    for (const e of entries) vitals.LCP = e.startTime!
  })
  observe('layout-shift', entries => {
    for (const e of entries) if (!e.hadRecentInput) vitals.CLS = (vitals.CLS ?? 0) + e.value!
  })
  observe('event', entries => {
    for (const e of entries) vitals.INP = Math.max(vitals.INP ?? 0, e.duration!)
  })
  let vitalsSent = false
  const sendVitals = () => {
    if (vitalsSent) return
    vitalsSent = true
    for (const name of ['LCP', 'CLS', 'INP']) {
      const value = vitals[name]
      if (value !== undefined) {
        log('web_vital', {
          'web_vital.name': name,
          'web_vital.value': Math.round(value * 1e4) / 1e4,
        })
      }
    }
  }

  // ---- Page views and navigation ----
  const pageView = () => log('page_view', { 'url.path': win.location?.pathname ?? '' })
  pageView()
  const onPopState = () => {
    breadcrumb(`navigate ${win.location.pathname}`)
    pageView()
  }
  win.addEventListener?.('popstate', onPopState)
  cleanups.push(() => win.removeEventListener?.('popstate', onPopState))

  // ---- Sending ----
  const flush = () => {
    endInteraction()
    if (spans.length) {
      const batch = spans.splice(0)
      send(
        '/v1/traces',
        JSON.stringify({
          resourceSpans: [
            {
              resource,
              scopeSpans: [
                {
                  scope: { name: 'benchdog-rum' },
                  spans: batch.map(s => ({
                    traceId: s.traceId,
                    spanId: s.spanId,
                    ...(s.parentSpanId ? { parentSpanId: s.parentSpanId } : {}),
                    name: s.name,
                    kind: s.kind,
                    startTimeUnixNano: ns(s.start),
                    endTimeUnixNano: ns(s.end ?? s.start),
                    attributes: otlpAttributes(s.attributes),
                    status: { code: s.error ? 2 : 0 },
                  })),
                },
              ],
            },
          ],
        }),
      )
    }
    if (logs.length) {
      const batch = logs.splice(0)
      send(
        '/v1/logs',
        JSON.stringify({
          resourceLogs: [
            { resource, scopeLogs: [{ scope: { name: 'benchdog-rum' }, logRecords: batch }] },
          ],
        }),
      )
    }
  }

  const onHide = () => {
    hiding = true
    sendVitals()
    flush()
    hiding = false
  }
  const onVisibility = () => {
    if (win.document?.visibilityState === 'hidden') onHide()
  }
  win.addEventListener?.('pagehide', onHide)
  win.document?.addEventListener('visibilitychange', onVisibility)
  cleanups.push(() => {
    win.removeEventListener?.('pagehide', onHide)
    win.document?.removeEventListener('visibilitychange', onVisibility)
  })
  const every = options.flushIntervalMs ?? 5000
  if (every > 0) {
    const timer = setInterval(flush, every)
    cleanups.push(() => clearInterval(timer))
  }

  const tracker = createTracker({
    send: (record: EventRecord) => void logs.push(record as unknown as Log),
    ...(options.schema ? { schema: options.schema } : {}),
    ...(options.rules ? { rules: options.rules } : {}),
    ...(options.consent
      ? { consent: () => options.consent!.state(), identity: () => options.consent!.identity() }
      : {}),
  })

  return {
    route(to, from) {
      if (routeSpan) endSpan(routeSpan)
      const span = startSpan(
        `route ${to}`,
        KIND_INTERNAL,
        { 'route.to': to, ...(from ? { 'route.from': from } : {}) },
        interaction,
      )
      routeSpan = span
      breadcrumb(`navigate ${to}`)
      pageView()
      return () => {
        if (routeSpan !== span) return
        routeSpan = undefined
        endSpan(span)
      }
    },
    flagChecked(key, variation) {
      const span = active()
      if (span) span.attributes[`feature_flag.${key}`] = variation
    },
    watchMachine(name, machine) {
      return machine.subscribe(m => breadcrumb(`state ${name}: ${m.configuration.join(' ')}`))
    },
    decision: kind => options.consent?.decision(kind) ?? 'full',
    setReplay(id) {
      replayId = id
    },
    replayChunk(id, seq, events) {
      log(
        'replay',
        { 'benchdog.replay.id': id, 'benchdog.replay.seq': seq },
        { eventName: 'benchdog.replay', body: { stringValue: JSON.stringify(events) } },
      )
    },
    track: (name, properties) => tracker.track(name, properties),
    error: report,
    breadcrumb,
    tracker,
    flush,
    settled: async () => {
      await Promise.all(pending)
    },
    stop() {
      endInteraction()
      for (const cleanup of cleanups.splice(0)) cleanup()
    },
  }
}
