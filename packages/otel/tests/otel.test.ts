import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { MemoryStore, createBenchdog, defineFlags } from '@benchdog-ts/core'
import { InMemoryLogRecordExporter } from '@opentelemetry/sdk-logs'
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base'
import { SpanKind, trace } from '@opentelemetry/api'
import { afterAll, beforeAll, describe, it } from 'vitest'

import {
  TRACE_HEADERS,
  traceModelCall,
  traceModelStream,
  corsAllowHeaders,
  enqueueJob,
  flagChecked,
  runJob,
  startBenchdogOtel,
  traceFields,
  withIncomingContext,
} from '../src/index.js'
import type { BenchdogOtel } from '../src/index.js'

const BROWSER_TRACE = '0af7651916cd43dd8448eb211c80319c'
const BROWSER_SPAN = 'b7ad6b7169203331'

/** The Node layer with exporters in memory: a request from the browser, a job, a log. */
class OtelHarness extends ComponentHarness {
  static create(): OtelHarness {
    return new OtelHarness({ driver: 'none' })
  }

  spans = new InMemorySpanExporter()
  logs = new InMemoryLogRecordExporter()
  otel!: BenchdogOtel
  queue: Record<string, unknown>[] = []
  fields: Record<string, string>[] = []

  async start(): Promise<void> {
    this.otel = startBenchdogOtel({
      service: 'shop-api',
      environment: 'production',
      release: '2.0.0',
      rules: { redact: [{ id: 'mail', detect: ['email'], action: 'mask' }] },
      spanExporter: this.spans,
      logExporter: this.logs,
      batch: false,
    })
  }

  /** The server handles `POST /checkout` from a browser click, checks a flag and enqueues a job. */
  async request(): Promise<void> {
    const store = new MemoryStore()
    await store.write(
      'production',
      { kind: 'putFlag', flag: { key: 'new-checkout', enabled: true, gates: { boolean: true } } },
      { actor: { id: 'seed' }, source: 'code' },
    )
    const flags = createBenchdog({
      store,
      environment: 'production',
      flags: defineFlags({ 'new-checkout': { type: 'boolean' } }),
      onEvaluation: flagChecked,
    })
    await flags.ready()
    const headers = { traceparent: `00-${BROWSER_TRACE}-${BROWSER_SPAN}-01` }
    await withIncomingContext(headers, () =>
      this.otel.tracer.startActiveSpan('POST /checkout', { kind: SpanKind.SERVER }, async span => {
        span.setAttribute('enduser.email', 'joe@example.com')
        flags.enabled('new-checkout')
        this.fields.push(traceFields())
        await enqueueJob('send-receipt', { order: 7 }, data => void this.queue.push(data))
        span.end()
      }),
    )
    flags.close()
  }

  /** A worker runs the job, and logs a line. */
  async work(): Promise<void> {
    await runJob('send-receipt', this.queue[0]!, () => {
      this.otel.logger.emit({ severityText: 'INFO', body: 'Receipt sent to joe@example.com' })
    })
    await this.otel.flush()
  }

  /** Each span as `<name> <kind> <parent name or the browser span>`. */
  async spanTree(): Promise<string[]> {
    const spans = this.spans.getFinishedSpans()
    const name = (id?: string) =>
      id === BROWSER_SPAN
        ? 'browser click'
        : (spans.find(s => s.spanContext().spanId === id)?.name ?? 'root')
    return spans.map(s => `${s.name} ${SpanKind[s.kind]} ${name(s.parentSpanContext?.spanId)}`)
  }

  /** The trace ids of the spans and the logs. */
  async traceIds(): Promise<string[]> {
    return [
      ...new Set([
        ...this.spans.getFinishedSpans().map(s => s.spanContext().traceId),
        ...this.logs.getFinishedLogRecords().map(l => l.spanContext?.traceId ?? 'none'),
      ]),
    ]
  }

  async serverAttributes(): Promise<Record<string, unknown>> {
    const span = this.spans.getFinishedSpans().find(s => s.name === 'POST /checkout')
    // code.test.ts checks the code origin of the server span.
    return Object.fromEntries(
      Object.entries(span?.attributes ?? {}).filter(([k]) => !k.startsWith('code.')),
    )
  }

  /** The links of the job span, as span names. */
  async jobLinks(): Promise<string[]> {
    const spans = this.spans.getFinishedSpans()
    const job = spans.find(s => s.name === 'process send-receipt')
    return (job?.links ?? []).map(
      l => spans.find(s => s.spanContext().spanId === l.context.spanId)?.name ?? '?',
    )
  }

  async logBodies(): Promise<unknown[]> {
    return this.logs.getFinishedLogRecords().map(l => l.body)
  }

  async resource(): Promise<Record<string, unknown>> {
    const span = this.spans.getFinishedSpans()[0]
    const a = span?.resource.attributes ?? {}
    return {
      service: a['service.name'],
      environment: a['deployment.environment.name'],
      version: a['service.version'],
    }
  }

  async logFields(): Promise<string[]> {
    return this.fields.map(f => `${f.trace_id} ${f.span_id ? 'span' : '-'}`)
  }

  async cors(existing: string[]): Promise<string[]> {
    return corsAllowHeaders(existing)
  }

  /**
   * A chat call to a model, through `traceModelCall`: its name, kind, status and attributes, or
   * the error message of a failed call.
   */
  async modelCall(options: { captureContent?: boolean; fail?: boolean } = {}) {
    let error = ''
    try {
      await traceModelCall(
        {
          provider: 'openai',
          model: 'gpt-4o',
          input: [{ role: 'user', content: 'Write to joe@example.com' }],
        },
        async () => {
          if (options.fail) throw new TypeError('Rate limit')
          return { model: 'gpt-4o-2024-08-06', usage: { input: 1000, output: 500 }, text: 'Done' }
        },
        result => ({
          responseModel: result.model,
          inputTokens: result.usage.input,
          outputTokens: result.usage.output,
          finishReasons: ['stop'],
          output: [{ role: 'assistant', content: result.text }],
        }),
        {
          captureContent: options.captureContent ?? false,
          prices: { 'gpt-4o-2024-08-06': { input: 2.5, output: 10 } },
        },
      )
    } catch (e) {
      error = (e as Error).message
    }
    await this.otel.flush()
    const span = this.spans.getFinishedSpans().at(-1)!
    return {
      name: span.name,
      kind: SpanKind[span.kind],
      status: span.status.code,
      attributes: { ...span.attributes },
      error,
    }
  }

  /**
   * A streamed chat call, through `traceModelStream`: the chunks that the caller got, the number
   * of ended spans when the first chunk came, and the span.
   */
  async modelStream(options: { fail?: boolean; take?: number; captureContent?: boolean } = {}) {
    let error = ''
    const before = this.spans.getFinishedSpans().length
    const texts: string[] = []
    let endedAtFirstChunk = -1
    let active = ''
    const stream = traceModelStream(
      {
        provider: 'openai',
        model: 'gpt-4o',
        input: [{ role: 'user', content: 'Write to joe@example.com' }],
      },
      async function* () {
        active = trace.getActiveSpan()?.spanContext().spanId ?? ''
        yield { text: 'Do' }
        if (options.fail) throw new TypeError('Rate limit')
        yield { text: 'ne' }
        yield { model: 'gpt-4o-2024-08-06', usage: { input: 1000, output: 500 }, stop: 'stop' }
      },
      (
        result,
        chunk: {
          text?: string
          model?: string
          stop?: string
          usage?: { input: number; output: number }
        },
      ) => ({
        ...result,
        ...(chunk.model ? { responseModel: chunk.model } : {}),
        ...(chunk.usage
          ? { inputTokens: chunk.usage.input, outputTokens: chunk.usage.output }
          : {}),
        ...(chunk.stop ? { finishReasons: [chunk.stop] } : {}),
        output: [
          {
            role: 'assistant',
            content: `${(result.output as { content: string }[] | undefined)?.[0]?.content ?? ''}${chunk.text ?? ''}`,
          },
        ],
      }),
      {
        captureContent: options.captureContent ?? false,
        prices: { 'gpt-4o-2024-08-06': { input: 2.5, output: 10 } },
      },
    )
    try {
      for await (const chunk of stream) {
        if (endedAtFirstChunk < 0) endedAtFirstChunk = this.spans.getFinishedSpans().length - before
        if (chunk.text) texts.push(chunk.text)
        if (texts.length === options.take) break
      }
    } catch (e) {
      error = (e as Error).message
    }
    await this.otel.flush()
    const span = this.spans.getFinishedSpans().at(-1)!
    return {
      name: span.name,
      kind: SpanKind[span.kind],
      status: span.status.code,
      attributes: { ...span.attributes },
      error,
      texts,
      endedAtFirstChunk,
      activeInCall: active === span.spanContext().spanId,
    }
  }
}
Harness({ host: testId('benchdog-otel') as Selector })(
  OtelHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

describe('from a browser click to a job, in one trace', () => {
  const otel = OtelHarness.create()
  beforeAll(async () => {
    await otel.start()
    await otel.request()
    await otel.work()
  })
  afterAll(() => otel.otel.shutdown())

  it('makes the server span a child of the browser span, and the job a child of the request', async () => {
    await otel
      .spanTree()
      .should.eql([
        'send send-receipt PRODUCER POST /checkout',
        'POST /checkout SERVER browser click',
        'process send-receipt CONSUMER send send-receipt',
      ])
    await otel.jobLinks().should.eql(['send send-receipt'])
  })

  it('keeps one trace id, for the spans and the logs', async () => {
    await otel.traceIds().should.eql([BROWSER_TRACE])
    await otel.logFields().should.eql([`${BROWSER_TRACE} span`])
  })

  it('adds the flag checks to the active span, and redacts before the export', async () => {
    await otel
      .serverAttributes()
      .should.eql({ 'feature_flag.new-checkout': 'on', 'enduser.email': '[REDACTED]' })
    await otel.logBodies().should.eql(['Receipt sent to [REDACTED]'])
  })

  it('has the resource of the app', async () => {
    await otel
      .resource()
      .should.eql({ service: 'shop-api', environment: 'production', version: '2.0.0' })
  })
})

it('adds the trace headers to the CORS allow-headers', async () => {
  await OtelHarness.create()
    .cors(['content-type', 'traceparent'])
    .should.eql(['content-type', 'traceparent', 'tracestate', 'baggage'])
  await OtelHarness.create()
    .cors([])
    .should.eql([...TRACE_HEADERS])
})

describe('model calls, with the OTel GenAI conventions', () => {
  const otel = OtelHarness.create()
  beforeAll(() => otel.start())
  afterAll(() => otel.otel.shutdown())
  const usage = {
    'gen_ai.operation.name': 'chat',
    'gen_ai.provider.name': 'openai',
    'gen_ai.request.model': 'gpt-4o',
    'gen_ai.response.model': 'gpt-4o-2024-08-06',
    'gen_ai.usage.input_tokens': 1000,
    'gen_ai.usage.output_tokens': 500,
    'gen_ai.response.finish_reasons': ['stop'],
    'benchdog.gen_ai.cost_usd': 0.0075,
  }

  const request = {
    'gen_ai.operation.name': 'chat',
    'gen_ai.provider.name': 'openai',
    'gen_ai.request.model': 'gpt-4o',
  }
  const streamed = {
    name: 'chat gpt-4o',
    kind: 'CLIENT',
    status: 0,
    attributes: usage,
    error: '',
    texts: ['Do', 'ne'],
    endedAtFirstChunk: 0,
    activeInCall: true,
  }

  it('makes a client span with the model, the tokens and the cost, and no messages', async () => {
    await otel
      .modelCall()
      .should.eql({ name: 'chat gpt-4o', kind: 'CLIENT', status: 0, attributes: usage, error: '' })
  })

  it('keeps the messages only when asked, and the exporter redacts them', async () => {
    await otel.modelCall({ captureContent: true }).should.eql({
      name: 'chat gpt-4o',
      kind: 'CLIENT',
      status: 0,
      attributes: {
        ...usage,
        'gen_ai.input.messages': '[{"role":"user","content":"Write to [REDACTED]"}]',
        'gen_ai.output.messages': '[{"role":"assistant","content":"Done"}]',
      },
      error: '',
    })
  })

  it('keeps the span of a streamed call open to the last chunk, and reads the usage from the chunks', async () => {
    await otel.modelStream().should.eql(streamed)
  })

  it('keeps the messages of a streamed call only when asked', async () => {
    await otel.modelStream({ captureContent: true }).should.eql({
      ...streamed,
      attributes: {
        ...usage,
        'gen_ai.input.messages': '[{"role":"user","content":"Write to [REDACTED]"}]',
        'gen_ai.output.messages': '[{"role":"assistant","content":"Done"}]',
      },
    })
  })

  it('ends the span of a streamed call that the caller stops', async () => {
    await otel
      .modelStream({ take: 1 })
      .should.eql({ ...streamed, attributes: request, texts: ['Do'] })
  })

  it('ends the span of a streamed call with the error of the stream, and throws it again', async () => {
    await otel.modelStream({ fail: true }).should.eql({
      ...streamed,
      status: 2,
      attributes: { ...request, 'error.type': 'TypeError' },
      error: 'Rate limit',
      texts: ['Do'],
    })
  })

  it('ends the span with the error of a failed call, and throws it again', async () => {
    await otel.modelCall({ fail: true }).should.eql({
      name: 'chat gpt-4o',
      kind: 'CLIENT',
      status: 2,
      attributes: {
        'gen_ai.operation.name': 'chat',
        'gen_ai.provider.name': 'openai',
        'gen_ai.request.model': 'gpt-4o',
        'error.type': 'TypeError',
      },
      error: 'Rate limit',
    })
  })
})
