import { redact } from '@benchdog-ts/core'
import type { ObserveRules } from '@benchdog-ts/core'
import { SpanKind, SpanStatusCode, context, propagation, trace } from '@opentelemetry/api'
import type { Attributes, Link, Tracer } from '@opentelemetry/api'
import { logs } from '@opentelemetry/api-logs'
import type { Logger } from '@opentelemetry/api-logs'
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks'
import { W3CTraceContextPropagator } from '@opentelemetry/core'
import type { ExportResult } from '@opentelemetry/core'
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { resourceFromAttributes } from '@opentelemetry/resources'
import {
  BatchLogRecordProcessor,
  LoggerProvider,
  SimpleLogRecordProcessor,
} from '@opentelemetry/sdk-logs'
import type { LogRecordExporter, ReadableLogRecord } from '@opentelemetry/sdk-logs'
import {
  BasicTracerProvider,
  BatchSpanProcessor,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base'
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace-base'

/** Options for {@link startBenchdogOtel}. */
export interface BenchdogOtelOptions {
  /** `service.name`. */
  service: string
  /** `deployment.environment.name`: the Benchdog environment. */
  environment: string
  /** `service.version`. */
  release?: string
  /** The OTLP/HTTP base URL of the Collector. Default `http://localhost:4318`. */
  endpoint?: string
  /** The Observe rules: the exporters redact the attributes and the log bodies (OBSERVE.md 4). */
  rules?: ObserveRules
  /** In place of the OTLP span exporter, for example an in-memory exporter in tests. */
  spanExporter?: SpanExporter
  /** In place of the OTLP log exporter. */
  logExporter?: LogRecordExporter
  /** Export in batches (default). `false` exports each record at once, for tests. */
  batch?: boolean
}

/** The result of {@link startBenchdogOtel}. */
export interface BenchdogOtel {
  tracer: Tracer
  logger: Logger
  /** Exports what is not exported yet. */
  flush(): Promise<void>
  /** Flushes, and removes the global providers. */
  shutdown(): Promise<void>
}

/** The headers of the trace context, for the CORS allow-headers of the API. */
export const TRACE_HEADERS = ['traceparent', 'tracestate', 'baggage'] as const

/** Adds {@link TRACE_HEADERS} to a CORS allow-headers list. */
export function corsAllowHeaders(existing: string[]): string[] {
  const lower = existing.map(h => h.toLowerCase())
  return [...existing, ...TRACE_HEADERS.filter(h => !lower.includes(h))]
}

const copyWith = <T extends object>(item: T, changes: Partial<T>): T =>
  Object.assign(Object.create(Object.getPrototypeOf(item) as object) as T, item, changes)

/** A span exporter that redacts the attributes of each span and event before the export. */
export class RedactingSpanExporter implements SpanExporter {
  constructor(
    private readonly inner: SpanExporter,
    private readonly rules: ObserveRules,
  ) {}

  export(spans: ReadableSpan[], done: (result: ExportResult) => void): void {
    Promise.all(
      spans.map(async span =>
        copyWith(span, {
          attributes: (await redact(span.attributes, this.rules)) as Attributes,
          events: await Promise.all(
            span.events.map(async e =>
              e.attributes
                ? { ...e, attributes: (await redact(e.attributes, this.rules)) as Attributes }
                : e,
            ),
          ),
        }),
      ),
    ).then(
      clean => this.inner.export(clean, done),
      (error: unknown) => done({ code: 1, error: error as Error }),
    )
  }

  shutdown(): Promise<void> {
    return this.inner.shutdown()
  }

  forceFlush(): Promise<void> {
    return this.inner.forceFlush?.() ?? Promise.resolve()
  }
}

/** A log exporter that redacts the body and the attributes of each record before the export. */
export class RedactingLogExporter implements LogRecordExporter {
  constructor(
    private readonly inner: LogRecordExporter,
    private readonly rules: ObserveRules,
  ) {}

  export(records: ReadableLogRecord[], done: (result: ExportResult) => void): void {
    Promise.all(
      records.map(async record => {
        const clean = await redact(
          { body: record.body ?? null, attributes: record.attributes },
          this.rules,
        )
        // A record is read-only after the emit, so the exporter gets a plain copy.
        const copy: ReadableLogRecord = {
          hrTime: record.hrTime,
          hrTimeObserved: record.hrTimeObserved,
          ...(record.spanContext ? { spanContext: record.spanContext } : {}),
          ...(record.severityText === undefined ? {} : { severityText: record.severityText }),
          ...(record.severityNumber === undefined ? {} : { severityNumber: record.severityNumber }),
          ...(record.eventName === undefined ? {} : { eventName: record.eventName }),
          body: clean.body as ReadableLogRecord['body'],
          resource: record.resource,
          instrumentationScope: record.instrumentationScope,
          attributes: (clean.attributes ?? {}) as ReadableLogRecord['attributes'],
          droppedAttributesCount: record.droppedAttributesCount,
        }
        return copy
      }),
    ).then(
      clean => this.inner.export(clean, done),
      (error: unknown) => done({ code: 1, error: error as Error }),
    )
  }

  shutdown(): Promise<void> {
    return this.inner.shutdown()
  }

  forceFlush(): Promise<void> {
    return (this.inner as { forceFlush?: () => Promise<void> }).forceFlush?.() ?? Promise.resolve()
  }
}

/**
 * Starts OpenTelemetry for a Node app, the Benchdog way: the global tracer and logger providers
 * with the Benchdog resource, OTLP/HTTP export with redaction, the W3C trace context and the
 * async context. Add the contrib instrumentations of your host (http, Express, Fastify, ...)
 * with `registerInstrumentations` after this call.
 */
export function startBenchdogOtel(options: BenchdogOtelOptions): BenchdogOtel {
  const endpoint = (options.endpoint ?? 'http://localhost:4318').replace(/\/$/, '')
  const resource = resourceFromAttributes({
    'service.name': options.service,
    'deployment.environment.name': options.environment,
    ...(options.release ? { 'service.version': options.release } : {}),
  })
  const rules = options.rules ?? {}
  const spanExporter = new RedactingSpanExporter(
    options.spanExporter ?? new OTLPTraceExporter({ url: `${endpoint}/v1/traces` }),
    rules,
  )
  const logExporter = new RedactingLogExporter(
    options.logExporter ?? new OTLPLogExporter({ url: `${endpoint}/v1/logs` }),
    rules,
  )
  const batch = options.batch ?? true
  const tracerProvider = new BasicTracerProvider({
    resource,
    spanProcessors: [
      batch ? new BatchSpanProcessor(spanExporter) : new SimpleSpanProcessor(spanExporter),
    ],
  })
  const loggerProvider = new LoggerProvider({
    resource,
    processors: [
      batch ? new BatchLogRecordProcessor(logExporter) : new SimpleLogRecordProcessor(logExporter),
    ],
  })
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable())
  propagation.setGlobalPropagator(new W3CTraceContextPropagator())
  trace.setGlobalTracerProvider(tracerProvider)
  logs.setGlobalLoggerProvider(loggerProvider)

  const flush = async () => {
    await tracerProvider.forceFlush()
    await loggerProvider.forceFlush()
    // A redacting exporter exports after a microtask or two.
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  return {
    tracer: trace.getTracer('benchdog'),
    logger: logs.getLogger('benchdog'),
    flush,
    async shutdown() {
      await flush()
      await tracerProvider.shutdown()
      await loggerProvider.shutdown()
      trace.disable()
      logs.disable()
      propagation.disable()
      context.disable()
    },
  }
}

/**
 * Adds a flag check to the active span: `feature_flag.<key>` is the variation. Give it to
 * `createBenchdog({ onEvaluation: flagChecked })`.
 */
export function flagChecked(key: string, variation: string | null): void {
  trace.getActiveSpan()?.setAttribute(`feature_flag.${key}`, variation ?? '')
}

/** The ids of the active span for a log line: a pino `mixin`, or the fields of any logger. */
export function traceFields(): { trace_id?: string; span_id?: string } {
  const span = trace.getActiveSpan()?.spanContext()
  return span ? { trace_id: span.traceId, span_id: span.spanId } : {}
}

/** Runs `fn` in the trace context of incoming request headers (`traceparent`, `tracestate`). */
export function withIncomingContext<T>(
  headers: Record<string, string | string[] | undefined>,
  fn: () => T,
): T {
  const carrier = Object.fromEntries(
    Object.entries(headers).flatMap(([k, v]) =>
      v === undefined ? [] : [[k.toLowerCase(), Array.isArray(v) ? v.join(',') : v]],
    ),
  )
  return context.with(propagation.extract(context.active(), carrier), fn)
}

/** The key of the trace context in the payload of a job. */
export const JOB_CONTEXT_KEY = '_benchdogTrace'

/**
 * Enqueues a job in a producer span. The payload carries the trace context, so the worker span
 * is in the same trace. Works with any queue (BullMQ: `data => queue.add(name, data)`).
 */
export async function enqueueJob<T extends Record<string, unknown>, R>(
  name: string,
  data: T,
  enqueue: (data: T & { [JOB_CONTEXT_KEY]: Record<string, string> }) => R | Promise<R>,
): Promise<R> {
  return trace
    .getTracer('benchdog')
    .startActiveSpan(
      `send ${name}`,
      { kind: SpanKind.PRODUCER, attributes: { 'messaging.operation.type': 'send' } },
      async span => {
        try {
          const carrier: Record<string, string> = {}
          propagation.inject(context.active(), carrier)
          return await enqueue({ ...data, [JOB_CONTEXT_KEY]: carrier })
        } finally {
          span.end()
        }
      },
    )
}

/**
 * Runs a job in a consumer span: a child of the producer span of the payload, with a link to it.
 * An error ends the span with the error status, and is thrown again.
 */
export async function runJob<R>(
  name: string,
  data: Record<string, unknown>,
  fn: () => R | Promise<R>,
): Promise<R> {
  const carrier = (data[JOB_CONTEXT_KEY] ?? {}) as Record<string, string>
  const parent = propagation.extract(context.active(), carrier)
  const producer = trace.getSpanContext(parent)
  const links: Link[] = producer ? [{ context: producer }] : []
  return context.with(parent, () =>
    trace
      .getTracer('benchdog')
      .startActiveSpan(
        `process ${name}`,
        { kind: SpanKind.CONSUMER, links, attributes: { 'messaging.operation.type': 'process' } },
        async span => {
          try {
            return await fn()
          } catch (error) {
            span.recordException(error as Error)
            span.setStatus({ code: SpanStatusCode.ERROR })
            throw error
          } finally {
            span.end()
          }
        },
      ),
  )
}

/** A call to a model, as the OTel GenAI conventions name it. */
export interface ModelCall {
  /** `gen_ai.provider.name`: `openai`, `anthropic`, `aws.bedrock`, ... */
  provider: string
  /** `gen_ai.request.model`. */
  model: string
  /** `gen_ai.operation.name`. Default `chat`. */
  operation?: string
  /** The input messages. They go in the span only with `captureContent`. */
  input?: unknown
}

/** What a model call gave. */
export interface ModelResult {
  responseModel?: string
  inputTokens?: number
  outputTokens?: number
  finishReasons?: string[]
  /** The output messages. They go in the span only with `captureContent`. */
  output?: unknown
}

/** Options for {@link traceModelCall}. */
export interface ModelCallOptions {
  /**
   * Keep the messages in `gen_ai.input.messages` and `gen_ai.output.messages` (JSON). The
   * exporter redacts them with the Observe rules. Default `false`: prompts can hold personal data.
   */
  captureContent?: boolean
  /** The USD price of 1M input and of 1M output tokens, by model. Gives `benchdog.gen_ai.cost_usd`. */
  prices?: Record<string, { input: number; output: number }>
}

/**
 * Runs a model call in a client span with the OTel GenAI conventions: the provider, the model,
 * the tokens, the finish reasons and the cost. Marquetry and other model clients call this.
 * `describe` reads the result. An error ends the span with the error status, and is thrown again.
 */
export async function traceModelCall<R>(
  call: ModelCall,
  fn: () => R | Promise<R>,
  describe: (result: R) => ModelResult,
  options: ModelCallOptions = {},
): Promise<R> {
  const operation = call.operation ?? 'chat'
  const attributes: Attributes = {
    'gen_ai.operation.name': operation,
    'gen_ai.provider.name': call.provider,
    'gen_ai.request.model': call.model,
  }
  return trace
    .getTracer('benchdog')
    .startActiveSpan(
      `${operation} ${call.model}`,
      { kind: SpanKind.CLIENT, attributes },
      async span => {
        try {
          const result = await fn()
          const r = describe(result)
          const model = r.responseModel ?? call.model
          const price = options.prices?.[model] ?? options.prices?.[call.model]
          span.setAttributes({
            ...(r.responseModel ? { 'gen_ai.response.model': r.responseModel } : {}),
            ...(r.inputTokens === undefined ? {} : { 'gen_ai.usage.input_tokens': r.inputTokens }),
            ...(r.outputTokens === undefined
              ? {}
              : { 'gen_ai.usage.output_tokens': r.outputTokens }),
            ...(r.finishReasons ? { 'gen_ai.response.finish_reasons': r.finishReasons } : {}),
            ...(price
              ? {
                  'benchdog.gen_ai.cost_usd':
                    Math.round(
                      ((r.inputTokens ?? 0) * price.input + (r.outputTokens ?? 0) * price.output) *
                        1e3,
                    ) / 1e9,
                }
              : {}),
            ...(options.captureContent && call.input !== undefined
              ? { 'gen_ai.input.messages': JSON.stringify(call.input) }
              : {}),
            ...(options.captureContent && r.output !== undefined
              ? { 'gen_ai.output.messages': JSON.stringify(r.output) }
              : {}),
          })
          return result
        } catch (error) {
          span.setAttribute('error.type', (error as Error).name ?? 'Error')
          span.recordException(error as Error)
          span.setStatus({ code: SpanStatusCode.ERROR })
          throw error
        } finally {
          span.end()
        }
      },
    )
}
