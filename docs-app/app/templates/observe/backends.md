# Backends

Benchdog is a thin layer on the official OpenTelemetry SDKs. Each package configures the SDK
with the Benchdog resource and OTLP/HTTP export with redaction, and adds flag checks on spans,
trace ids in logs, CORS headers and job context. Add the contrib instrumentations of your host.

## Node

```ts
import { createBenchdog } from '@benchdog-ts/core'
import { enqueueJob, flagChecked, runJob, startBenchdogOtel, traceFields } from '@benchdog-ts/otel'

startBenchdogOtel({
  service: 'shop-api',
  environment: 'production',
  release: process.env.GIT_SHA,
  endpoint: 'http://collector:4318',
  rules,
})
const flags = createBenchdog({ store, environment: 'production', onEvaluation: flagChecked })
const log = pino({ mixin: traceFields })

await enqueueJob('send-receipt', { order: 7 }, data => queue.add('send-receipt', data))
worker.process(job => runJob('send-receipt', job.data, () => sendReceipt(job.data)))
```

Add `corsAllowHeaders(existing)` to the CORS allow-headers of the API, so the browser can send
`traceparent`.

## Ruby

```ruby
Benchdog::Otel.configure(service: "shop-api", environment: "production", release: ENV["GIT_SHA"]) do |c|
  c.use "OpenTelemetry::Instrumentation::Rails"
  c.use "OpenTelemetry::Instrumentation::Sidekiq"
end

flags = Benchdog::Client.new(store: store, environment: "production",
                             on_evaluation: Benchdog::Otel.method(:flag_checked))
Rails.application.config.log_tags = [->(_) { Benchdog::Otel.log_tag }]
```

## Python

```python
import benchdog
import benchdog_otel

otel = benchdog_otel.configure(service="shop-api", environment="production", rules=rules)
flags = benchdog.Client(store, "production", on_evaluation=benchdog_otel.flag_checked)
logging.getLogger().addFilter(benchdog_otel.TraceFilter())
```

The wheel links spans, log records and exceptions to the code. Server spans of views, job spans
and `traced` spans get the function, the file and the line. `TraceFilter` adds the caller of
each record at warning and above, with no stack capture. An exception on a span also gives an
error record with its frames and 5 redacted context lines, and Benchdog groups it into an issue.

```python
otel = benchdog_otel.configure(
    service="shop-api",
    environment="production",
    code_origin=True,  # False turns off the code origin of spans.
    log_code_origin="warn",  # "all", or False.
    context_lines=True,  # False sends no source lines.
)

with benchdog_otel.traced("PaymentService.charge"):
    charge(order)

# settings.py: after the middleware of the Django instrumentation.
MIDDLEWARE = [
    ...,
    "benchdog_otel.django.ServerTimingMiddleware",
    "benchdog_otel.django.CodeOriginMiddleware",
]
```

The resource gets the repository and the commit from `BENCHDOG_REPOSITORY_URL` and
`BENCHDOG_COMMIT`, or from the CI variables. For Flask, use `benchdog_otel.flask.code_origin(app)`
and `benchdog_otel.server_timing(app.wsgi_app)`.

## Go, Java and .NET

There is no Benchdog package. Use the official OTel SDK, and set these names:

| Name                          | Where      | Value                                                    |
| ----------------------------- | ---------- | -------------------------------------------------------- |
| `service.name`                | Resource   | The name of the service                                  |
| `deployment.environment.name` | Resource   | The Benchdog environment                                 |
| `service.version`             | Resource   | The release                                              |
| `feature_flag.<key>`          | Span       | The variation of each flag check                         |
| `benchdog.fingerprint`        | Log record | The issue fingerprint of an error (OBSERVE.md section 6) |

Send OTLP to the Collector. Redaction then runs in the Collector only, so keep personal data out
of attributes in these SDKs.
