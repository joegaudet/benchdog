import '@harnessed-ts/should/register'

import { createServer } from 'node:http'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { createConsent } from '@benchdog-ts/client'
import type { Consent } from '@benchdog-ts/client'
import type { ObserveRules } from '@benchdog-ts/core'
import { trace } from '@opentelemetry/api'
import type { Attributes, Span as ApiSpan, TracerProvider } from '@opentelemetry/api'
import { WebTracerProvider } from '@opentelemetry/sdk-trace-web'
import { afterEach, describe, it } from 'vitest'

import { createRum } from '../src/index.js'
import { benchdogResource, benchdogSpanProcessor, startWebSdk } from '../src/web-sdk.js'
import type { WebSdk, WebSdkOptions } from '../src/web-sdk.js'

type Attr = { key: string; value: Record<string, unknown> }
interface Span {
  name: string
  attributes: Attr[]
  events?: { name: string; attributes: Attr[] }[]
  links?: { attributes: Attr[] }[]
}
interface Body {
  resourceSpans: {
    resource: { attributes: Attr[] }
    scopeSpans: { scope: { name: string }; spans: Span[] }[]
  }[]
}

const record = (attrs: Attr[]) =>
  Object.fromEntries(attrs.map(a => [a.key, Object.values(a.value)[0]]))

/** Redacts each email: the detector of OBSERVE.md section 4.3. */
const MASK_EMAIL: ObserveRules = { redact: [{ id: 'email', action: 'mask', detect: ['email'] }] }

/**
 * The web SDK entry of `@benchdog-ts/rum`, with a Collector in memory. The OTLP exporter of the
 * SDK sends each batch to it over HTTP.
 */
class WebSdkHarness extends ComponentHarness {
  /** Starts the Collector. It does not start the SDK. */
  static async collector(): Promise<WebSdkHarness> {
    const harness = new WebSdkHarness({ driver: 'none' })
    harness.server = createServer((request, response) => {
      const chunks: Buffer[] = []
      request.on('data', (chunk: Buffer) => chunks.push(chunk))
      request.on('end', () => {
        harness.received.push({
          line: `${request.method} ${request.url} ${request.headers['content-type']}`,
          headers: request.headers,
          body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Body,
        })
        response.writeHead(200, { 'content-type': 'application/json' }).end('{}')
      })
    })
    await new Promise<void>(resolve => harness.server.listen(0, '127.0.0.1', resolve))
    return harness
  }

  /** Starts the Collector and the SDK, with analytics consent when no consent is given. */
  static async start(
    options: Partial<WebSdkOptions> = {},
    consent: Consent | null = granted(),
  ): Promise<WebSdkHarness> {
    const harness = await WebSdkHarness.collector()
    harness.sdk = startWebSdk({ ...harness.options(), ...(consent ? { consent } : {}), ...options })
    return harness
  }

  server!: Server
  sdk: WebSdk | undefined
  /** The provider of the app, when the app does not use `startWebSdk`. */
  own: WebTracerProvider | undefined
  received: { line: string; headers: Record<string, unknown>; body: Body }[] = []

  /** The options that each test gives to the entry. */
  options(): WebSdkOptions {
    const { port } = this.server.address() as AddressInfo
    return {
      // The slash at the end is there on purpose: the core removes it too.
      endpoint: `http://127.0.0.1:${port}/`,
      service: 'shop',
      environment: 'production',
      release: '1.4.0',
    }
  }

  /** A provider that the app makes itself, with the Benchdog processor and resource. */
  async ownProvider(options: Partial<WebSdkOptions> = {}): Promise<void> {
    const all = { consent: granted(), ...this.options(), ...options }
    this.own = new WebTracerProvider({
      resource: benchdogResource(all),
      spanProcessors: [benchdogSpanProcessor(all)],
    })
  }

  /** The start of `startWebSdk` when the page has this tracer provider: the error, or `started`. */
  async startWith(provider: TracerProvider): Promise<string> {
    trace.setGlobalTracerProvider(provider)
    try {
      this.sdk = startWebSdk(this.options())
      return 'started'
    } catch (error) {
      return (error as Error).message
    }
  }

  /** A library starts a span with the OpenTelemetry API. */
  async begin(name: string, attributes: Attributes = {}): Promise<ApiSpan> {
    const provider: TracerProvider = this.own ?? trace
    return provider.getTracer('switchyard').startSpan(name, { attributes })
  }

  /** A library makes a span, with one event when `event` is given, and ends it. */
  async span(name: string, attributes: Attributes = {}, event?: Attributes): Promise<void> {
    const span = await this.begin(name, attributes)
    if (event) span.addEvent('note', event)
    span.end()
  }

  private async flush(): Promise<void> {
    await (this.own ? this.own.forceFlush() : this.sdk?.flush())
  }

  private spans(): Span[] {
    return this.received.flatMap(r =>
      r.body.resourceSpans.flatMap(rs => rs.scopeSpans.flatMap(s => s.spans)),
    )
  }

  /** The names of the spans that the Collector got. */
  async spanNames(): Promise<string[]> {
    await this.flush()
    return this.spans().map(s => s.name)
  }

  /** The attributes of the span with this name. */
  async spanAttributes(name: string): Promise<Record<string, unknown>> {
    await this.flush()
    return record(this.spans().find(s => s.name === name)?.attributes ?? [])
  }

  /** A library makes a span with a link to another span, and ends it. */
  async linked(name: string, attributes: Attributes): Promise<void> {
    const provider: TracerProvider = this.own ?? trace
    const context = { traceId: '1'.repeat(32), spanId: '2'.repeat(16), traceFlags: 1 }
    provider
      .getTracer('switchyard')
      .startSpan(name, { links: [{ context, attributes }] })
      .end()
  }

  /** The attributes of the first link of the span with this name. */
  async linkAttributes(name: string): Promise<Record<string, unknown>> {
    await this.flush()
    return record(this.spans().find(s => s.name === name)?.links?.[0]?.attributes ?? [])
  }

  /** The attributes of the first event of the span with this name. */
  async eventAttributes(name: string): Promise<Record<string, unknown>> {
    await this.flush()
    return record(this.spans().find(s => s.name === name)?.events?.[0]?.attributes ?? [])
  }

  /** The resource of the first batch, without the `telemetry.sdk.*` keys of the SDK. */
  async resource(): Promise<Record<string, unknown>> {
    await this.flush()
    const all = record(this.received[0]?.body.resourceSpans[0]?.resource.attributes ?? [])
    return Object.fromEntries(Object.entries(all).filter(([k]) => !k.startsWith('telemetry.sdk.')))
  }

  /**
   * The resource that the RUM core sends for the same options, without `telemetry.sdk.name`. The
   * two entries must name the app in the same way.
   */
  async coreResource(options: Partial<WebSdkOptions> = {}): Promise<Record<string, unknown>> {
    const bodies: { resourceLogs: { resource: { attributes: Attr[] } }[] }[] = []
    const rum = createRum({
      ...this.options(),
      ...options,
      flushIntervalMs: 0,
      observe: () => undefined,
      transport: (_path, body) => void bodies.push(JSON.parse(body) as (typeof bodies)[number]),
    })
    rum.flush()
    rum.stop()
    const all = record(bodies[0]?.resourceLogs[0]?.resource.attributes ?? [])
    return Object.fromEntries(Object.entries(all).filter(([k]) => !k.startsWith('telemetry.sdk.')))
  }

  /** `telemetry.sdk.name` of the first batch. */
  async sdkName(): Promise<string> {
    await this.flush()
    return String(
      record(this.received[0]?.body.resourceSpans[0]?.resource.attributes ?? [])[
        'telemetry.sdk.name'
      ],
    )
  }

  /** Each request as `<method> <path> <content type>`. */
  async requests(): Promise<string[]> {
    await this.flush()
    return this.received.map(r => r.line)
  }

  /** The value of one header of the first request. */
  async header(name: string): Promise<string> {
    await this.flush()
    return String(this.received[0]?.headers[name])
  }

  /** The names of the tracers (the scopes) of the spans. */
  async scopes(): Promise<string[]> {
    await this.flush()
    return this.received.flatMap(r =>
      r.body.resourceSpans.flatMap(rs => rs.scopeSpans.map(s => s.scope.name)),
    )
  }

  async stop(): Promise<void> {
    await this.sdk?.stop()
    await this.own?.shutdown()
    trace.disable()
    await new Promise(resolve => this.server.close(resolve))
  }
}
Harness({ host: testId('benchdog-rum-web-sdk') as Selector })(
  WebSdkHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

const storage = () => {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  }
}
const consent = (mode: 'opt-in' | 'opt-out' = 'opt-in') =>
  createConsent({
    mode,
    storage: storage(),
    session: storage(),
    gtag: null,
    gpc: false,
    random: () => 'anon-1',
    fetch: async () => new Response(null),
  })
const YES = { analytics: true, replay: false, marketing: false }
const NO = { analytics: false, replay: false, marketing: false }
function granted(): Consent {
  const c = consent()
  void c.choose(YES)
  return c
}

let sdk: WebSdkHarness | undefined
afterEach(async () => {
  await sdk?.stop()
  sdk = undefined
})

describe('startWebSdk', () => {
  it('sends a span of a library to /v1/traces of the endpoint, as OTLP JSON', async () => {
    sdk = await WebSdkHarness.start()
    await sdk.span('switchyard.transition', { 'switchyard.machine': 'cart' })
    await sdk.requests().should.eql(['POST /v1/traces application/json'])
    await sdk.spanNames().should.eql(['switchyard.transition'])
    await sdk.scopes().should.eql(['switchyard'])
    await sdk.spanAttributes('switchyard.transition').should.eql({ 'switchyard.machine': 'cart' })
  })

  it('sends the resource of the core: the service, the environment and the release', async () => {
    sdk = await WebSdkHarness.start()
    await sdk.span('switchyard.transition')
    await sdk.resource().should.eql({
      'deployment.environment.name': 'production',
      'service.name': 'shop',
      'service.version': '1.4.0',
    })
    await sdk.sdkName().should.equal('opentelemetry')
  })

  it('sends the same resource as the RUM core, with a release and with none', async () => {
    sdk = await WebSdkHarness.start()
    await sdk.span('switchyard.transition')
    await sdk.resource().should.eql(await sdk.coreResource())
    await sdk.stop()
    sdk = await WebSdkHarness.start({ release: undefined })
    await sdk.span('switchyard.transition')
    await sdk.resource().should.eql(await sdk.coreResource({ release: undefined }))
  })

  it('sends the headers of the options with each batch', async () => {
    sdk = await WebSdkHarness.start({ headers: { 'x-benchdog-key': 'k1' } })
    await sdk.span('switchyard.transition')
    await sdk.header('x-benchdog-key').should.equal('k1')
  })

  it('sends nothing when no span ended', async () => {
    sdk = await WebSdkHarness.start()
    await sdk.requests().should.eql([])
  })

  it('without a consent service, each span goes out', async () => {
    sdk = await WebSdkHarness.start({}, null)
    await sdk.span('switchyard.transition')
    await sdk.spanNames().should.eql(['switchyard.transition'])
  })

  describe('consent', () => {
    it('no choice, opt-in mode: sends no span', async () => {
      sdk = await WebSdkHarness.start({}, consent())
      await sdk.span('switchyard.transition')
      await sdk.requests().should.eql([])
    })

    it('no choice, opt-out mode: sends the span', async () => {
      sdk = await WebSdkHarness.start({}, consent('opt-out'))
      await sdk.span('switchyard.transition')
      await sdk.spanNames().should.eql(['switchyard.transition'])
    })

    it('the user opts in: sends the spans that end after the choice only', async () => {
      const c = consent()
      sdk = await WebSdkHarness.start({}, c)
      await sdk.span('before the choice')
      const open = await sdk.begin('open at the choice')
      await c.choose(YES)
      open.end()
      await sdk.span('after the choice')
      await sdk.spanNames().should.eql(['open at the choice', 'after the choice'])
    })

    it('the user opts out: sends no span', async () => {
      const c = consent('opt-out')
      sdk = await WebSdkHarness.start({}, c)
      await c.choose(NO)
      await sdk.span('switchyard.transition')
      await sdk.requests().should.eql([])
    })

    it('the user takes back consent: the next span that ends is not sent', async () => {
      const c = granted()
      sdk = await WebSdkHarness.start({}, c)
      await sdk.span('ended with consent')
      const open = await sdk.begin('open at the withdrawal')
      await c.choose(NO)
      open.end()
      await sdk.span('after the withdrawal')
      // The core has the same rule: a span that ended with consent stays in the batch.
      await sdk.spanNames().should.eql(['ended with consent'])
    })
  })

  describe('redaction', () => {
    it('redacts an email in a span attribute', async () => {
      sdk = await WebSdkHarness.start({ rules: MASK_EMAIL })
      await sdk.span('formwright.submit', { 'form.owner': 'mail ada@shop.example now', n: 2 })
      await sdk
        .spanAttributes('formwright.submit')
        .should.eql({ 'form.owner': 'mail [REDACTED] now', n: 2 })
    })

    it('redacts an email in an event attribute', async () => {
      sdk = await WebSdkHarness.start({ rules: MASK_EMAIL })
      await sdk.span('formwright.submit', {}, { 'note.text': 'from ada@shop.example' })
      await sdk.eventAttributes('formwright.submit').should.eql({ 'note.text': 'from [REDACTED]' })
    })

    it('redacts an email in a link attribute', async () => {
      sdk = await WebSdkHarness.start({ rules: MASK_EMAIL })
      await sdk.linked('formwright.submit', { 'link.owner': 'ada@shop.example' })
      await sdk.linkAttributes('formwright.submit').should.eql({ 'link.owner': '[REDACTED]' })
    })

    it('does not send a span when the user takes back consent during its redaction', async () => {
      const c = granted()
      sdk = await WebSdkHarness.start({ rules: MASK_EMAIL }, c)
      await sdk.span('formwright.submit', { 'form.owner': 'ada@shop.example' })
      void c.choose(NO)
      await sdk.requests().should.eql([])
    })

    it('drops an attribute that a key rule drops', async () => {
      sdk = await WebSdkHarness.start({
        rules: { redact: [{ id: 'secret', action: 'drop', keys: ['password'] }] },
      })
      await sdk.span('formwright.submit', { 'form.password': 'hunter2', 'form.id': 'login' })
      await sdk.spanAttributes('formwright.submit').should.eql({ 'form.id': 'login' })
    })

    it('does not send a span when its redaction fails', async () => {
      // A hash rule with no salt is an error of the rules (OBSERVE.md section 4.2).
      sdk = await WebSdkHarness.start({
        rules: { redact: [{ id: 'email', action: 'hash', detect: ['email'] }] },
      })
      await sdk.span('formwright.submit', { 'form.owner': 'ada@shop.example' })
      await sdk.requests().should.eql([])
    })
  })

  describe('one provider for each page', () => {
    it('does not start when the page has a tracer provider', async () => {
      sdk = await WebSdkHarness.collector()
      await sdk
        .startWith(new WebTracerProvider())
        .should.match(/already has an OpenTelemetry tracer provider/)
    })

    it('stop() removes the provider, so a second start works', async () => {
      sdk = await WebSdkHarness.start()
      await sdk.sdk!.stop()
      sdk.sdk = startWebSdk({ ...sdk.options(), consent: granted() })
      await sdk.span('switchyard.transition')
      await sdk.spanNames().should.eql(['switchyard.transition'])
    })
  })
})

describe('benchdogSpanProcessor', () => {
  it('gives the provider of the app the consent, the redaction and the export', async () => {
    sdk = await WebSdkHarness.collector()
    await sdk.ownProvider({ rules: MASK_EMAIL })
    await sdk.span('formwright.submit', { 'form.owner': 'ada@shop.example' })
    await sdk.spanAttributes('formwright.submit').should.eql({ 'form.owner': '[REDACTED]' })
    await sdk.resource().should.eql({
      'deployment.environment.name': 'production',
      'service.name': 'shop',
      'service.version': '1.4.0',
    })
  })

  it('drops the spans of the provider of the app with no consent', async () => {
    sdk = await WebSdkHarness.collector()
    await sdk.ownProvider({ consent: consent() })
    await sdk.span('formwright.submit')
    await sdk.requests().should.eql([])
  })
})
