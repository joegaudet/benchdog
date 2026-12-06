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

- `TraceFilter`: a logging filter that adds `trace_id` and `span_id` to each record.
- `cors_allow_headers(existing)`: adds `traceparent`, `tracestate` and `baggage`.
- `incoming_context(headers)`: runs a block in the trace context of request headers.
- `otel.enqueue_job(name, data, enqueue)` and `otel.run_job(name, data, fn)`: keep one trace
  from the request to the worker, with any queue.

The full guide is at <https://joegaudet.com/benchdog/observe/backend>.
