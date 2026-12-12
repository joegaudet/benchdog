import { context, propagation, ProxyTracerProvider, trace } from '@opentelemetry/api'
import type { Attributes } from '@opentelemetry/api'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { defaultResource, resourceFromAttributes } from '@opentelemetry/resources'
import type { Resource } from '@opentelemetry/resources'
import { BatchSpanProcessor, WebTracerProvider } from '@opentelemetry/sdk-trace-web'
import type {
  BufferConfig,
  ReadableSpan,
  SDKRegistrationConfig,
  SpanExporter,
  SpanProcessor,
  WebTracerConfig,
} from '@opentelemetry/sdk-trace-web'
import { redact } from '@benchdog-ts/core'

import type { RumOptions } from './index.js'

/**
 * What the Benchdog span processor needs. The names and the meanings are those of
 * {@link RumOptions}, so an app can give the same object to `createRum` and to this entry.
 */
export interface BenchdogProcessorOptions extends Pick<
  RumOptions,
  'endpoint' | 'service' | 'environment' | 'release' | 'consent' | 'rules'
> {
  /**
   * Headers for each request to the Collector, for example a key of a gateway. The core sends
   * none. With headers, the exporter of the SDK uses `fetch`, not `sendBeacon`.
   */
  headers?: Record<string, string>
  /** The exporter. Default: the OTLP/HTTP JSON exporter of the SDK, to `<endpoint>/v1/traces`. */
  exporter?: SpanExporter
  /** The batch settings of the `BatchSpanProcessor` of the SDK. */
  batch?: BufferConfig
}

/** Options for {@link startWebSdk}. */
export interface WebSdkOptions extends BenchdogProcessorOptions {
  /** The settings of the SDK: the sampler, the limits, the id generator. */
  tracer?: Omit<WebTracerConfig, 'resource' | 'spanProcessors'>
  /**
   * More span processors of the app. They run before the Benchdog processor, and they get each
   * span, with no consent check and no redaction.
   */
  spanProcessors?: SpanProcessor[]
  /** The context manager and the propagator. Default: those of the SDK. */
  registration?: SDKRegistrationConfig
}

/** The web SDK of the page, started by {@link startWebSdk}. */
export interface WebSdk {
  /** The tracer provider of the SDK. It is the global provider of the page. */
  readonly provider: WebTracerProvider
  /** Sends the spans now. */
  flush(): Promise<void>
  /** Sends the spans, stops the SDK and removes the global provider. */
  stop(): Promise<void>
}

/**
 * The resource of the app for the SDK: the attributes that the RUM core sends (the service, the
 * environment and the release), and the `telemetry.sdk.*` attributes of the SDK.
 */
export function benchdogResource(
  options: Pick<RumOptions, 'service' | 'environment' | 'release'>,
): Resource {
  // The same keys as the resource of `createRum`. A test compares the two. The core does not
  // export a helper for them, because an export makes the core larger.
  return defaultResource().merge(
    resourceFromAttributes({
      'service.name': options.service,
      'deployment.environment.name': options.environment,
      ...(options.release ? { 'service.version': options.release } : {}),
    }),
  )
}

/**
 * A span processor with the consent and the redaction of Benchdog, for a provider of the
 * OpenTelemetry web SDK. When a span ends:
 *
 * 1. With the consent decision `drop` for spans, the span goes nowhere. The check is at the end
 *    of the span, as in the RUM core. A span that ended with consent stays in the batch.
 * 2. The Observe rules redact its attributes, and the attributes of its events and links.
 * 3. A `BatchSpanProcessor` of the SDK sends it to `<endpoint>/v1/traces`.
 */
export function benchdogSpanProcessor(options: BenchdogProcessorOptions): SpanProcessor {
  const { rules, consent } = options
  const dropped = () => (consent?.decision('span') ?? 'full') === 'drop'
  const next = new BatchSpanProcessor(
    options.exporter ??
      new OTLPTraceExporter({
        url: `${options.endpoint.replace(/\/$/, '')}/v1/traces`,
        headers: options.headers ?? {},
      }),
    options.batch,
  )
  const pending = new Set<Promise<void>>()
  const clean = (attributes: Attributes | undefined) =>
    redact(attributes ?? {}, rules!) as Promise<Attributes>
  const settled = async () => {
    while (pending.size) await Promise.all(pending)
  }

  return {
    onStart() {},
    onEnd(span: ReadableSpan) {
      if (dropped()) return
      // With no rules, the span is ready now: a flush when the page hides gets it.
      if (!rules) return next.onEnd(span)
      const done: Promise<void> = Promise.all([
        clean(span.attributes),
        Promise.all(span.events.map(e => clean(e.attributes))),
        Promise.all(span.links.map(l => clean(l.attributes))),
      ])
        .then(
          ([attributes, events, links]) => {
            // The redaction is async: the user can take back consent while it runs.
            if (dropped()) return
            // The span of the SDK is read-only here: the copy has the clean values over it.
            next.onEnd(
              Object.create(span, {
                attributes: { value: attributes },
                events: {
                  value: span.events.map((e, i) => ({ ...e, attributes: events[i]! })),
                },
                links: { value: span.links.map((l, i) => ({ ...l, attributes: links[i]! })) },
              }) as ReadableSpan,
            )
          },
          // A span that the rules cannot redact does not leave the page.
          () => undefined,
        )
        .finally(() => pending.delete(done))
      pending.add(done)
    },
    forceFlush: () => settled().then(() => next.forceFlush()),
    shutdown: () => settled().then(() => next.shutdown()),
  }
}

/** `true` when the page has a global OpenTelemetry tracer provider. */
function hasProvider(): boolean {
  const current = trace.getTracerProvider() as Partial<ProxyTracerProvider>
  // With no provider, the API gives its proxy, and the proxy gives the no-op provider.
  return current.getDelegate?.() !== new ProxyTracerProvider().getDelegate()
}

/**
 * Starts the official OpenTelemetry web SDK as the tracer provider of the page, with the
 * resource of the app and the Benchdog span processor ({@link benchdogSpanProcessor}). A span
 * that a library makes with `@opentelemetry/api` then goes through the SDK to the Collector.
 *
 * A page has one tracer provider. Do not use this entry together with a `createRum` that is the
 * provider of the page (its `otel` option): this function throws when the page has a provider.
 */
export function startWebSdk(options: WebSdkOptions): WebSdk {
  if (hasProvider()) {
    throw new Error(
      'The page already has an OpenTelemetry tracer provider, and a page has one. Remove the ' +
        'other provider (for example the `otel` option of createRum), or add ' +
        'benchdogSpanProcessor() to it.',
    )
  }
  const provider = new WebTracerProvider({
    ...options.tracer,
    resource: benchdogResource(options),
    spanProcessors: [...(options.spanProcessors ?? []), benchdogSpanProcessor(options)],
  })
  provider.register(options.registration)
  let stopped = false
  return {
    provider,
    flush: () => provider.forceFlush(),
    async stop() {
      if (stopped) return
      stopped = true
      await provider.shutdown()
      // A provider that another caller registered after this one stays.
      if ((trace.getTracerProvider() as Partial<ProxyTracerProvider>).getDelegate?.() !== provider)
        return
      trace.disable()
      context.disable()
      propagation.disable()
    },
  }
}
