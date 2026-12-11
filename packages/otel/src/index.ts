import type { ServerResponse } from 'node:http'

import { COMMIT, httpsRemote, redact, releaseCode } from '@benchdog-ts/core'
import type { ObserveRules } from '@benchdog-ts/core'
import {
  SpanKind,
  SpanStatusCode,
  context,
  isSpanContextValid,
  propagation,
  trace,
} from '@opentelemetry/api'
import type { Attributes, Link, Span, Tracer } from '@opentelemetry/api'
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

import { CodeOriginProcessor, callerOrigin, entrySpan, resetSettings, settings } from './code.js'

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
  /**
   * Put the code origin (`code.function.name`, `code.file.path`, `code.line.number`,
   * `code.column.number`) on entry spans, job spans and `traced()` spans. Default `true`.
   */
  codeOrigin?: boolean
  /**
   * The pino levels that get the code origin of the caller from {@link benchdogPinoMixin}:
   * `'warn'` and above (default), `'all'`, or `false` for none.
   */
  logCodeOrigin?: 'warn' | 'all' | false
  /** Send 5 redacted context lines of the first 5 in-app frames of an exception. Default `true`. */
  contextLines?: boolean
  /** `vcs.repository.url.full`. Default: from the environment (`releaseCode` of the core). */
  repositoryUrl?: string
  /** `vcs.ref.head.revision`. Default: from the environment (`releaseCode` of the core). */
  commit?: string
  /** The root of the code paths in `code.file.path` and the frames. Default `process.cwd()`. */
  projectRoot?: string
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
  const fromEnv = releaseCode(process.env)
  const repositoryUrl = options.repositoryUrl
    ? httpsRemote(options.repositoryUrl)
    : fromEnv.repositoryUrl
  const commit = options.commit ?? fromEnv.commit
  const resource = resourceFromAttributes({
    'service.name': options.service,
    'deployment.environment.name': options.environment,
    ...(options.release ? { 'service.version': options.release } : {}),
    ...(repositoryUrl ? { 'vcs.repository.url.full': repositoryUrl } : {}),
    ...(commit && COMMIT.test(commit) ? { 'vcs.ref.head.revision': commit.toLowerCase() } : {}),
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
  const loggerProvider = new LoggerProvider({
    resource,
    processors: [
      batch ? new BatchLogRecordProcessor(logExporter) : new SimpleLogRecordProcessor(logExporter),
    ],
  })
  const codeProcessor = new CodeOriginProcessor(loggerProvider.getLogger('benchdog'))
  Object.assign(settings, {
    codeOrigin: options.codeOrigin ?? true,
    logCodeOrigin: options.logCodeOrigin ?? 'warn',
    contextLines: options.contextLines ?? true,
    projectRoot: options.projectRoot ?? process.cwd(),
    rules,
    processor: codeProcessor,
  })
  const tracerProvider = new BasicTracerProvider({
    resource,
    spanProcessors: [
      codeProcessor,
      batch ? new BatchSpanProcessor(spanExporter) : new SimpleSpanProcessor(spanExporter),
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
      resetSettings()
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

/** The pino level of `warn`. */
const PINO_WARN = 40

/**
 * A pino `mixin`: the ids of the active span ({@link traceFields}), and the code origin of the
 * caller at warn and above (`logCodeOrigin` of {@link startBenchdogOtel}).
 */
export function benchdogPinoMixin(): (
  mergeObject: object,
  level: number,
) => Record<string, string | number> {
  return (_mergeObject, level) => {
    const fields: Record<string, string | number> = traceFields()
    const mode = settings.logCodeOrigin
    if (mode === false || (mode === 'warn' && level < PINO_WARN)) return fields
    const origin = callerOrigin() ?? {}
    for (const [key, value] of Object.entries(origin)) {
      if (typeof value === 'string' || typeof value === 'number') fields[key] = value
    }
    return fields
  }
}

/** Puts an exception on a span: the exception event and the error status. */
const fail = (span: Span | undefined, error: unknown) => {
  span?.recordException(error as Error)
  span?.setStatus({ code: SpanStatusCode.ERROR })
}

/**
 * Runs `fn` in an internal span with the name `name`. With `codeOrigin`, the span has the file and
 * line of the `traced()` call. An error ends the span with the error status, writes an error
 * record (an issue), and is thrown again.
 */
export function traced<R>(name: string, fn: (span: Span) => R | Promise<R>): Promise<R> {
  const origin = settings.codeOrigin ? callerOrigin() : undefined
  return trace
    .getTracer('benchdog')
    .startActiveSpan(name, { attributes: origin ?? {} }, async span => {
      try {
        return await fn(span)
      } catch (error) {
        fail(span, error)
        throw error
      } finally {
        span.end()
      }
    })
}

/**
 * Wraps a route handler of Express, Fastify or Hono. With `codeOrigin`, the entry span of the
 * request gets the file and line of the `tracedRoute()` call and the name of the handler. An error
 * of the handler goes on the entry span as an exception (an issue), and is thrown again.
 */
export function tracedRoute<A extends unknown[], R>(handler: (...args: A) => R): (...args: A) => R {
  // shortcut: the origin is the line of the tracedRoute() call, not of the handler body. Upgrade
  // when V8 gives the location of a function with no inspector session.
  const captured = callerOrigin()
  const origin: Attributes | undefined = captured && {
    ...captured,
    'code.function.name': handler.name,
  }
  if (origin && !handler.name) delete origin['code.function.name']
  return function (this: unknown, ...args: A): R {
    const entry = entrySpan()
    if (origin && settings.codeOrigin) entry?.setAttributes(origin)
    try {
      const result = handler.apply(this, args)
      if (result instanceof Promise) {
        return result.catch((error: unknown) => {
          fail(entry, error)
          throw error
        }) as R
      }
      return result
    } catch (error) {
      fail(entry, error)
      throw error
    }
  }
}

/**
 * The `Server-Timing` value of the entry span of the request (`traceparent;desc="00-…-01"`), so
 * the RUM core links the page load to the trace of the document. `undefined` with no span.
 */
export function serverTimingValue(): string | undefined {
  const span = entrySpan()?.spanContext()
  if (!span || !isSpanContextValid(span)) return undefined
  const flags = span.traceFlags.toString(16).padStart(2, '0')
  return `traceparent;desc="00-${span.traceId}-${span.spanId}-${flags}"`
}

const isHtml = (type: unknown) => /^text\/html\b/i.test(String(type ?? ''))

/** The content type in the headers argument of `writeHead`. */
const typeIn = (args: unknown[]): unknown => {
  const headers = args.find(
    (a): a is Record<string, unknown> => typeof a === 'object' && a !== null && !Array.isArray(a),
  )
  const key = headers && Object.keys(headers).find(k => k.toLowerCase() === 'content-type')
  return key && headers[key]
}

/**
 * A `(req, res, next)` middleware for Express and Connect. It adds `Server-Timing` with
 * {@link serverTimingValue} to each HTML response (`text/html`). Fastify:
 * `fastify.addHook('onRequest', (req, reply, done) => mw(req.raw, reply.raw, done))`. It does not
 * set `Timing-Allow-Origin`: a page on another origin than its server needs that header.
 */
export function serverTiming(): (
  req: unknown,
  res: ServerResponse,
  next: (error?: unknown) => void,
) => void {
  return (_req, res, next) => {
    const value = serverTimingValue()
    if (value) {
      const writeHead = res.writeHead as (...args: unknown[]) => ServerResponse
      res.writeHead = function (this: ServerResponse, ...args: unknown[]) {
        if (isHtml(res.getHeader('content-type') ?? typeIn(args))) {
          res.appendHeader('Server-Timing', value)
        }
        return writeHead.apply(this, args)
      } as ServerResponse['writeHead']
    }
    next()
  }
}

/** The Hono form of {@link serverTiming}: `app.use(honoServerTiming())`. */
export function honoServerTiming(): (
  c: { res: Response },
  next: () => Promise<void>,
) => Promise<void> {
  return async (c, next) => {
    const value = serverTimingValue()
    await next()
    if (value && isHtml(c.res.headers.get('content-type'))) {
      c.res.headers.append('Server-Timing', value)
    }
  }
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
  const origin = settings.codeOrigin ? callerOrigin() : undefined
  return context.with(parent, () =>
    trace.getTracer('benchdog').startActiveSpan(
      `process ${name}`,
      {
        kind: SpanKind.CONSUMER,
        links,
        attributes: { 'messaging.operation.type': 'process', ...origin },
      },
      async span => {
        try {
          return await fn()
        } catch (error) {
          fail(span, error)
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

/** The attributes of the result of a model call: the model, the tokens, the cost, the messages. */
function modelResultAttributes(
  call: ModelCall,
  r: ModelResult,
  options: ModelCallOptions,
): Attributes {
  const model = r.responseModel ?? call.model
  const price = options.prices?.[model] ?? options.prices?.[call.model]
  return {
    ...(r.responseModel ? { 'gen_ai.response.model': r.responseModel } : {}),
    ...(r.inputTokens === undefined ? {} : { 'gen_ai.usage.input_tokens': r.inputTokens }),
    ...(r.outputTokens === undefined ? {} : { 'gen_ai.usage.output_tokens': r.outputTokens }),
    ...(r.finishReasons ? { 'gen_ai.response.finish_reasons': r.finishReasons } : {}),
    ...(price
      ? {
          'benchdog.gen_ai.cost_usd':
            Math.round(
              ((r.inputTokens ?? 0) * price.input + (r.outputTokens ?? 0) * price.output) * 1e3,
            ) / 1e9,
        }
      : {}),
    ...(options.captureContent && call.input !== undefined
      ? { 'gen_ai.input.messages': JSON.stringify(call.input) }
      : {}),
    ...(options.captureContent && r.output !== undefined
      ? { 'gen_ai.output.messages': JSON.stringify(r.output) }
      : {}),
  }
}

/**
 * Runs a model call in a client span with the OTel GenAI conventions: the provider, the model,
 * the tokens, the finish reasons and the cost. The server that calls the model uses this.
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
          span.setAttributes(modelResultAttributes(call, describe(result), options))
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

/**
 * A streamed model call in a client span, with the same attributes as {@link traceModelCall}.
 * The span starts when the caller reads the first chunk. It ends after the last chunk, on an
 * error of the stream, or when the caller stops. `fn` runs with the span as the active span.
 * `describe` gets the result so far and each chunk, and returns the new result.
 */
export async function* traceModelStream<C>(
  call: ModelCall,
  fn: () => AsyncIterable<C> | Promise<AsyncIterable<C>>,
  describe: (result: ModelResult, chunk: C) => ModelResult,
  options: ModelCallOptions = {},
): AsyncGenerator<C, void, undefined> {
  const operation = call.operation ?? 'chat'
  const span = trace.getTracer('benchdog').startSpan(`${operation} ${call.model}`, {
    kind: SpanKind.CLIENT,
    attributes: {
      'gen_ai.operation.name': operation,
      'gen_ai.provider.name': call.provider,
      'gen_ai.request.model': call.model,
    },
  })
  const active = trace.setSpan(context.active(), span)
  let result: ModelResult = {}
  let done = false
  try {
    const chunks = (await context.with(active, fn))[Symbol.asyncIterator]()
    try {
      for (;;) {
        // The stream of the caller runs in `next`, so the span is the active span there.
        const step = await context.with(active, () => chunks.next())
        if (step.done) break
        result = describe(result, step.value)
        yield step.value
      }
      done = true
    } finally {
      if (!done) await chunks.return?.()
    }
    span.setAttributes(modelResultAttributes(call, result, options))
  } catch (error) {
    span.setAttribute('error.type', (error as Error).name ?? 'Error')
    span.recordException(error as Error)
    span.setStatus({ code: SpanStatusCode.ERROR })
    throw error
  } finally {
    span.end()
  }
}
