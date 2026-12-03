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
