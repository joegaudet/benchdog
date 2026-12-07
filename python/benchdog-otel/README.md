# benchdog-otel

Benchdog Observe for Python. A thin layer on the OpenTelemetry SDK: the Benchdog resource,
OTLP/HTTP export with redaction, flag checks on spans, trace ids in logs, and job traces.

```python
import benchdog
import benchdog_otel

otel = benchdog_otel.configure(
    service="shop-api",
    environment="production",
    release="2.0.0",
    endpoint="http://collector:4318",
    rules=observe_rules,  # the Observe rules of the environment
)
flags = benchdog.Client(store, "production", on_evaluation=benchdog_otel.flag_checked)
```

Then add the contrib instrumentations of your host (Django, Flask, FastAPI, Celery, ...).

- `TraceFilter`: a logging filter that adds `trace_id` and `span_id` to each record. At warning
  and above, it also adds the caller: `code.function.name`, `code.file.path` and
  `code.line.number`, from the record. It makes no stack capture.
- `otel.log_handler()`: a logging handler that exports each record in the trace of its span,
  with the caller.
- `cors_allow_headers(existing)`: adds `traceparent`, `tracestate` and `baggage`.
- `incoming_context(headers)`: runs a block in the trace context of request headers.
- `otel.enqueue_job(name, data, enqueue)` and `otel.run_job(name, data, fn)`: keep one trace
  from the request to the worker, with any queue.
- `traced(name)`: a span around a block (`with traced("charge"):`) or a function
  (`@traced("charge")`).
- `server_timing(wsgi_app)`: adds `Server-Timing: traceparent;desc="00-<trace>-<span>-01"` to
  each `text/html` response. The RUM core puts the page load in the trace of the request.

## Code links

The wheel links spans, log records and exceptions to the code:

- The resource gets `vcs.repository.url.full` and `vcs.ref.head.revision`. They come from
  `BENCHDOG_REPOSITORY_URL` and `BENCHDOG_COMMIT`, else from the CI variables (`GITHUB_SHA`,
  `CI_COMMIT_SHA`, `SOURCE_VERSION`).
- Server spans of views, job spans and `traced` spans get the code origin: the function, the
  file relative to the project root, and the line. Library frames are skipped.
- When a span records an exception, the wheel also writes an error record. It has
  `exception.*`, `benchdog.fingerprint` and `benchdog.frames`. The frames have 5 context lines
  for the first 5 frames of the app, after the redaction rules. Benchdog groups the records
  into issues.

```python
otel = benchdog_otel.configure(
    service="shop-api",
    environment="production",
    code_origin=True,  # The code origin of spans.
    log_code_origin="warn",  # "all", or False.
    context_lines=True,  # The source lines of exception frames.
    repository_url=None,  # Default: from the environment.
    commit=None,  # Default: from the environment.
    project_root=None,  # Default: the current folder.
)
```

For Django, install `benchdog-otel[django]` and add the middleware after the middleware of the
Django instrumentation:

```python
MIDDLEWARE = [
    ...,
    "benchdog_otel.django.ServerTimingMiddleware",
    "benchdog_otel.django.CodeOriginMiddleware",  # The view origin and the error records.
]
```

For Flask, install `benchdog-otel[flask]`:

```python
benchdog_otel.flask.code_origin(app)
app.wsgi_app = benchdog_otel.server_timing(app.wsgi_app)
```

The full guide is at <https://ember-workbench.dev/benchdog/observe/backend>.
