import '@harnessed-ts/should/register'

import type * as Http from 'node:http'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { SpanKind } from '@opentelemetry/api'
import { registerInstrumentations } from '@opentelemetry/instrumentation'
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express'
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http'
import { InMemoryLogRecordExporter } from '@opentelemetry/sdk-logs'
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base'
import { Hono } from 'hono'
import { afterAll, beforeAll, describe, it } from 'vitest'

import { honoServerTiming, startBenchdogOtel } from '../src/index.js'
import type { BenchdogOtel } from '../src/index.js'
import { shopApp } from './fixtures/express-app.js'

const require = createRequire(import.meta.url)
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const APP = 'tests/fixtures/express-app.ts'
const APP_LINES = readFileSync(new URL('fixtures/express-app.ts', import.meta.url), 'utf8').split(
  '\n',
)
const ROUTE_LINE = APP_LINES.findIndex(l => l.includes('// next line: route')) + 2
const BROWSER_TRACE = '0af7651916cd43dd8448eb211c80319c'
const BROWSER = { traceparent: `00-${BROWSER_TRACE}-b7ad6b7169203331-01` }

/** A real HTTP server with the contrib instrumentations of http and Express, and a Hono app. */
class ServerHarness extends ComponentHarness {
  static create(): ServerHarness {
    return new ServerHarness({ driver: 'none' })
  }

  spans = new InMemorySpanExporter()
  logs = new InMemoryLogRecordExporter()
  otel!: BenchdogOtel
  server!: Http.Server
  base = ''
  stopInstrumentations: () => void = () => undefined

  async start(): Promise<void> {
    this.otel = startBenchdogOtel({
      service: 'shop-api',
      environment: 'production',
      projectRoot: ROOT,
      spanExporter: this.spans,
      logExporter: this.logs,
      batch: false,
    })
    this.stopInstrumentations = registerInstrumentations({
      instrumentations: [new HttpInstrumentation(), new ExpressInstrumentation()],
    })
    const http = require('http') as typeof Http
    this.server = http.createServer(shopApp())
    await new Promise<void>(resolve => this.server.listen(0, '127.0.0.1', resolve))
    const address = this.server.address()
    this.base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
  }

  async stop(): Promise<void> {
    await new Promise(resolve => this.server.close(resolve))
    this.stopInstrumentations()
    await this.otel.shutdown()
  }

  /** The server span of the request of `path`. */
  private serverSpan(path: string) {
    return this.spans
      .getFinishedSpans()
      .find(s => s.kind === SpanKind.SERVER && s.name === `GET ${path}`)
  }

  /**
   * A browser loads `path`: the status, the Server-Timing and Timing-Allow-Origin headers (with
   * `<server>` for the id of the server span) and the code attributes of the server span.
   */
  async load(path: string) {
    const response = await fetch(`${this.base}${path}`, { headers: BROWSER })
    await response.text()
    await this.otel.flush()
    const span = this.serverSpan(path)
    const id = span?.spanContext().spanId ?? '?'
    return {
      status: response.status,
      serverTiming: response.headers.get('server-timing')?.replace(id, '<server>') ?? null,
      timingAllowOrigin: response.headers.get('timing-allow-origin'),
      code: Object.fromEntries(
        Object.entries(span?.attributes ?? {}).filter(([k]) => k.startsWith('code.')),
      ),
    }
  }

  /**
   * The error records of the request of `path` (the type, the trace and the span of the record),
   * and the exceptions of the server span.
   */
  async issues(path: string) {
    const spans = this.spans.getFinishedSpans()
    return {
      records: this.logs
        .getFinishedLogRecords()
        .filter(r => r.attributes['benchdog.fingerprint'] !== undefined)
        .map(r => ({
          type: r.attributes['exception.type'],
          trace: r.spanContext?.traceId,
          span: spans.find(s => s.spanContext().spanId === r.spanContext?.spanId)?.name,
        })),
      serverSpan: this.serverSpan(path)?.events.map(e => e.attributes?.['exception.type']),
    }
  }

  /** A Hono app with `honoServerTiming()` answers `path` in a server span. */
  async hono(path: string) {
    const app = new Hono()
    app.use(honoServerTiming())
    app.get('/page', c => c.html('<p>Shop</p>'))
    app.get('/api', c => c.json({ ok: true }))
    let id = ''
    let trace = ''
    const response = await this.otel.tracer.startActiveSpan(
      `GET ${path}`,
      { kind: SpanKind.SERVER },
      async span => {
        id = span.spanContext().spanId
        trace = span.spanContext().traceId
        const r = await app.request(path)
        span.end()
        return r
      },
    )
    return (
      response.headers.get('server-timing')?.replace(id, '<server>').replace(trace, '<trace>') ??
      null
    )
  }
}
Harness({ host: testId('benchdog-otel-server') as Selector })(
  ServerHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

describe('an Express app with the http and Express instrumentations', () => {
  const app = ServerHarness.create()
  beforeAll(() => app.start())
  afterAll(() => app.stop())

  it('adds Server-Timing to an HTML response, and the route origin to the server span', async () => {
    await app.load('/checkout').should.eql({
      status: 200,
      serverTiming: `traceparent;desc="00-${BROWSER_TRACE}-<server>-01"`,
      timingAllowOrigin: null,
      code: {
        'code.function.name': 'checkoutPage',
        'code.file.path': APP,
        'code.line.number': ROUTE_LINE,
        'code.column.number': APP_LINES[ROUTE_LINE - 1]!.indexOf('tracedRoute(') + 1,
      },
    })
  })

  it('adds no Server-Timing to JSON, and no origin to a route with no tracedRoute()', async () => {
    // The http instrumentation starts the server span in `Server#emit`: no app frame is there.
    await app
      .load('/api/cart')
      .should.eql({ status: 200, serverTiming: null, timingAllowOrigin: null, code: {} })
  })

  it('records the error of a route on the server span, and writes one issue record', async () => {
    await app.load('/orders')
    // The Express instrumentation records the same error on its span first: the dedupe keeps one.
    await app.issues('/orders').should.eql({
      records: [{ type: 'PaymentDeclined', trace: BROWSER_TRACE, span: 'request handler' }],
      serverSpan: ['PaymentDeclined'],
    })
  })
})

describe('a Hono app', () => {
  const app = ServerHarness.create()
  beforeAll(() => app.start())
  afterAll(() => app.stop())

  it('adds Server-Timing to an HTML response only', async () => {
    await app.hono('/page').should.equal('traceparent;desc="00-<trace>-<server>-01"')
    await app.hono('/api').should.equal(null)
  })
})
