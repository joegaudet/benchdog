# benchdog-otel

A thin Benchdog layer on the OpenTelemetry Ruby SDK.

```ruby
Benchdog::Otel.configure(service: "shop", environment: "production", release: ENV["GIT_SHA"]) do |c|
  c.use "OpenTelemetry::Instrumentation::Rails"
  c.use "OpenTelemetry::Instrumentation::Sidekiq"
end

flags = Benchdog::Client.new(store: store, environment: "production",
                             on_evaluation: Benchdog::Otel.method(:flag_checked))
Rails.application.config.log_tags = [->(_) { Benchdog::Otel.log_tag }]
```

- The exporter redacts the span attributes with the Observe rules before the export.
- `flag_checked` adds `feature_flag.<key>` to the current span.
- `cors_allow_headers` adds `traceparent`, `tracestate` and `baggage` for the browser.
- `enqueue_job` and `run_job` carry the trace context in a job payload, for a queue that has no
  contrib instrumentation.

## Code origin and exception issues

```ruby
Benchdog::Otel.configure(service: "shop", environment: "production",
                         code_origin: true, log_code_origin: :warn, context_lines: true) do |c|
  c.use "OpenTelemetry::Instrumentation::ActionPack"
end

Benchdog::Otel.traced("PaymentService.charge") { charge(order) }
Rails.application.config.middleware.use Benchdog::Otel::ServerTiming
logger.warn("Card declined #{Benchdog::Otel.log_fields(:warn)}")
```

- The spans get `code.function.name`, `code.file.path` and `code.line.number`: the server span
  of a Rails controller action (`OrdersController#create` at the line of the method), the
  consumer span of `run_job`, and each `traced` span (the line that calls it). The path is
  relative to `project_root` (default `Rails.root`, else the current folder). Library frames
  are skipped. `code_origin: false` turns this off.
- `log_fields(level)` and `log_tag(level)` add the caller of the log line at warn and above.
  `log_code_origin: :all` adds it at all levels, and `false` at none. With no level, they give
  only the trace ids.
- An exception in `traced`, in `run_job` or in a controller action writes an error log record
  with the span and trace ids, `exception.*`, `benchdog.fingerprint` and `benchdog.frames`. The
  server groups the records into issues. The first 5 in-app frames get 5 context lines from
  the file on disk. The `rules:` redact each line. `context_lines: false` turns them off.
- The resource gets `vcs.repository.url.full` and `vcs.ref.head.revision` from
  `repository_url:` and `commit:`, else from `BENCHDOG_REPOSITORY_URL`, `BENCHDOG_COMMIT` and
  the CI variables.
- `Benchdog::Otel::ServerTiming` adds `Server-Timing: traceparent;desc="00-<trace>-<span>-01"`
  to HTML responses. The RUM core links the page load to the trace of the document request.
  Put it after the OpenTelemetry Rack middleware.
