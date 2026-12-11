# @benchdog-ts/otel

Benchdog Observe for Node. A thin layer on the OpenTelemetry JS SDK: the Benchdog resource,
OTLP/HTTP export with redaction, flag checks on spans, trace ids in logs, job traces, the code
origin of spans and logs, and backend errors as issues.

```ts
import { createBenchdog } from '@benchdog-ts/core'
import { benchdogPinoMixin, flagChecked, startBenchdogOtel } from '@benchdog-ts/otel'

const otel = startBenchdogOtel({
  service: 'shop-api',
  environment: 'production',
  release: '2.0.0',
  endpoint: 'http://collector:4318',
  rules, // the Observe rules of the environment
})
const flags = createBenchdog({ store, environment: 'production', onEvaluation: flagChecked })
const log = pino({ mixin: benchdogPinoMixin() })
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
  only with `captureContent: true`, and the exporter redacts them. The server that calls the
  model uses this.
- `traceModelStream(call, fn, describe, options)`: the same span for a streamed call. It returns
  the chunks of `fn`. The span ends after the last chunk, on an error, or when the caller stops.
  `describe(result, chunk)` returns the new result for each chunk.
- `otel.logger`: the OpenTelemetry logger. The export redacts the body and the attributes.

## Code origin and issues

`startBenchdogOtel` has these options for the code links of the dashboard (OBSERVE.md section 11):

| Option          | Default              | What it does                                                    |
| --------------- | -------------------- | --------------------------------------------------------------- |
| `codeOrigin`    | `true`               | Put the code origin on entry spans, job spans and `traced()`.   |
| `logCodeOrigin` | `'warn'`             | The pino levels with the code origin: `'all'`, or `false`.      |
| `contextLines`  | `true`               | Send 5 redacted lines of code for each of 5 frames of an error. |
| `repositoryUrl` | from the environment | `vcs.repository.url.full` on the resource.                      |
| `commit`        | from the environment | `vcs.ref.head.revision` on the resource.                        |
| `projectRoot`   | `process.cwd()`      | The root of the file paths in the code origin and the frames.   |

The environment variables are `BENCHDOG_REPOSITORY_URL` and `BENCHDOG_COMMIT`, or the CI
variables (`GITHUB_REPOSITORY`, `GITHUB_SHA`, `CI_PROJECT_URL`, `CI_COMMIT_SHA`,
`SOURCE_VERSION`).

The code origin is `code.function.name`, `code.file.path`, `code.line.number` and
`code.column.number`. It is the first frame of the stack that is in your app: the SDK skips its
own frames and the frames in `node_modules`.

- `traced(name, fn)`: runs `fn` in a span. The span has the file and the line of the `traced()`
  call.
- `runJob(name, data, fn)`: the job span has the file and the line of the `runJob()` call.
- Entry spans: a server span with no parent in the same service gets the code origin of the code
  that starts it. The http instrumentation starts its span before your route runs, so its stack
  has no app frame. Wrap a route handler in `tracedRoute(handler)` to give the route to the server
  span: `app.get('/checkout', tracedRoute(function checkoutPage(req, res) { … }))`. The origin is
  the line of the `tracedRoute()` call, and the function is the name of the handler.
- `benchdogPinoMixin()`: the trace ids, and the code origin of the caller at warn and above.

A span that records an exception (`runJob`, `traced`, `tracedRoute` or an instrumentation) also
writes an error record with `exception.type`, `exception.message`, `exception.stacktrace`,
`benchdog.fingerprint` and `benchdog.frames`. The dashboard groups these records into issues. The
frames have the file paths relative to `projectRoot`. The first 5 frames in your app have 5 lines
of code from the file on disk. The SDK redacts each line with the Observe rules. Set
`contextLines: false` to send no code.

The code origin adds about 20 µs to a request with 1 entry span (the limit is 30 µs). Run
`pnpm --filter @benchdog-ts/otel bench` after `pnpm build` to measure it.

## A trace for the page load

`serverTiming()` adds `Server-Timing: traceparent;desc="00-<trace>-<span>-01"` to each HTML
response. The RUM core reads it and puts the page load in the trace of the server.

```ts
const timing = serverTiming()
app.use(timing) // Express and Connect
fastify.addHook('onRequest', (req, reply, done) => timing(req.raw, reply.raw, done))
hono.use(honoServerTiming())
```

The middleware does not set `Timing-Allow-Origin`. When the page and the server have different
origins, set `Timing-Allow-Origin` to the origin of the page. Else the browser hides the entry.

The full guide is at <https://ember-workbench.dev/benchdog/observe/backend>.
