# @benchdog-ts/otel

Benchdog Observe for Node. A thin layer on the OpenTelemetry JS SDK: the Benchdog resource,
OTLP/HTTP export with redaction, flag checks on spans, trace ids in logs, and job traces.

```ts
import { createBenchdog } from '@benchdog-ts/core'
import { flagChecked, startBenchdogOtel, traceFields } from '@benchdog-ts/otel'

const otel = startBenchdogOtel({
  service: 'shop-api',
  environment: 'production',
  release: '2.0.0',
  endpoint: 'http://collector:4318',
  rules, // the Observe rules of the environment
})
const flags = createBenchdog({ store, environment: 'production', onEvaluation: flagChecked })
const log = pino({ mixin: traceFields })
```

Then add the contrib instrumentations of your host (http, Express, Fastify, Hono, Nest, Next)
with `registerInstrumentations`.

- `corsAllowHeaders(existing)`: adds `traceparent`, `tracestate` and `baggage`.
- `withIncomingContext(headers, fn)`: runs `fn` in the trace context of request headers.
- `enqueueJob(name, data, enqueue)` and `runJob(name, data, fn)`: keep one trace from the request
  to the worker, with any queue (BullMQ: `data => queue.add(name, data)`).
- `traceModelCall(call, fn, describe, options)`: a model call as a client span with the OTel
  GenAI conventions (`gen_ai.provider.name`, `gen_ai.request.model`, the tokens and the finish
  reasons), and `benchdog.gen_ai.cost_usd` from `options.prices`. The messages go in the span
  only with `captureContent: true`, and the exporter redacts them. Marquetry calls this.
- `otel.logger`: the OpenTelemetry logger. The export redacts the body and the attributes.

The full guide is at <https://joegaudet.com/benchdog/observe/backend>.
