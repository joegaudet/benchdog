# RUM

`@benchdog-ts/rum` is the browser core. It is 15 kB gzip or less (a test checks the bundle) and
does not use the OTel JS SDK.

```ts
import { createRum } from '@benchdog-ts/rum'

const rum = createRum({
  endpoint: 'https://otel.shop.example',
  service: 'shop-web',
  environment: 'production',
  release: '1.4.2',
  consent,
  rules: payload.rules,
  propagate: ['https://api.shop.example'],
})
```

## What it records

- Page views, and the web vitals LCP, CLS and INP (sent when the page hides).
- Errors, with the fingerprint, the stack, the last 30 breadcrumbs and the release.
- An interaction span for each click or submit. Its name is the Harnessed selector of the
  element (`click [data-test-save]`), never its text.
- Fetch and XHR spans, children of the interaction. `traceparent` goes to the page origin and
  to the `propagate` origins only, so the backend span is a child of the click.
- Typed events with `rum.track(name, properties)`.

The Collector must allow the page origin: `benchdog collector-config --cors https://shop.example`.

## Router spans and flag checks

| Front end | Call                                                   |
| --------- | ------------------------------------------------------ |
| Ember     | `instrumentRum(owner, rum)` in an instance initializer |
| React     | `useRumRoute(rum, pathname)`                           |
| Vue       | `instrumentRouter(router, rum)`                        |
| Svelte    | `routeSpans(rum, pathStore)`                           |

Each one makes a route span for each transition. In Ember, each flag check of the `benchdog`
service also goes on the active span. `rum.watchMachine(name, interpreter)` adds a breadcrumb for
each state change of a Switchyard machine.

## The official OpenTelemetry web SDK

A library can make spans with `@opentelemetry/api`. Those spans need a tracer provider on the
page. `@benchdog-ts/rum/web-sdk` is a second entry. It starts the official OpenTelemetry web SDK
as that provider.

Use this entry when the app needs the full SDK: a sampler, span processors of the app, or
OpenTelemetry instrumentations. In all other cases, use the core only. The core stays small.

The size cost is about 19 kB gzip (19,113 bytes, and a test checks it). That is the SDK, its
OTLP exporter and the API. The entry is not in the 15 kB budget of the core. An app that does
not import the entry does not load the SDK.

Install the SDK packages. They are optional peer dependencies:

```bash
npm install @opentelemetry/api@1.9.0 @opentelemetry/sdk-trace-web@2 \
  @opentelemetry/resources@2 @opentelemetry/exporter-trace-otlp-http@0.212.0
```

`@opentelemetry/sdk-trace-web` 2 needs `@opentelemetry/api` below 1.10.

```ts
import { startWebSdk } from '@benchdog-ts/rum/web-sdk'

const options = { endpoint, service, environment, release, consent, rules: payload.rules }
const rum = createRum(options)
const sdk = startWebSdk({ ...options, tracer: { sampler } })
```

The SDK sends the spans to `/v1/traces` of the same Collector, with the same service,
environment and release. The Benchdog span processor applies the consent and the redaction:

- The processor reads the consent decision when a span ends. With no analytics consent, it
  drops the span. A span that ended before the opt-in is not sent later.
- A span that ended with consent stays in the batch. After the user takes back consent, the
  processor drops each span that ends.
- The Observe rules redact the attributes of the span, of its events and of its links. The
  processor does not redact the span name. Do not put personal data in a span name.
- When the rules cannot redact a span, the processor drops it.

An app with a provider of its own adds the processor to it:

```ts
import { benchdogResource, benchdogSpanProcessor } from '@benchdog-ts/rum/web-sdk'

new WebTracerProvider({
  resource: benchdogResource(options),
  spanProcessors: [benchdogSpanProcessor(options)],
}).register()
```

A page has one tracer provider. `startWebSdk` throws when the page has one. Use one of the two
paths: the core as the provider (the `otel` option of `createRum`), or this entry. Do not use
the two together.

The two paths have these differences:

- The SDK makes the parent of a span from the OpenTelemetry context. A library span is not a
  child of the interaction span of the core.
- The spans of the SDK do not carry `benchdog.replay.id`.
- `telemetry.sdk.name` is `opentelemetry`, not `benchdog-rum`.
- A processor in `spanProcessors` of `startWebSdk` gets each span, with no consent check and no
  redaction. Do not export from it.

`createRum` can run on the same page for page views, errors, web vitals and events. If the app
adds the OpenTelemetry fetch instrumentation, tell it to ignore the Collector URL.
