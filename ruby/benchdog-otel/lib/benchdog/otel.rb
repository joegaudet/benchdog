# frozen_string_literal: true

require "benchdog"
require "opentelemetry/sdk"
require "opentelemetry/exporter/otlp"

module Benchdog
  # A thin Benchdog layer on the OpenTelemetry Ruby SDK. Add the contrib instrumentations of your
  # host and jobs in the block of `configure` (Rails, Sidekiq, ActiveJob, ...).
  module Otel
    TRACE_HEADERS = %w[traceparent tracestate baggage].freeze
    JOB_CONTEXT_KEY = "_benchdog_trace"

    module_function

    # Configures the SDK: the Benchdog resource, OTLP/HTTP export with redaction (OBSERVE.md 4).
    #
    #   Benchdog::Otel.configure(service: "shop", environment: "production") do |c|
    #     c.use "OpenTelemetry::Instrumentation::Rails"
    #   end
    #
    # Options: `release:` (service.version), `endpoint:` (the OTLP/HTTP base URL, default
    # http://localhost:4318), `rules:` (the Observe rules), `exporter:` (in place of the OTLP
    # exporter, for tests) and `batch:` (default true; false exports each span at once).
    def configure(service:, environment:, **options, &block)
      attributes = { "service.name" => service, "deployment.environment.name" => environment }
      attributes["service.version"] = options[:release] if options[:release]
      processor = span_processor(options)
      OpenTelemetry::SDK.configure do |c|
        c.resource = OpenTelemetry::SDK::Resources::Resource.create(attributes)
        c.add_span_processor(processor)
        block&.call(c)
      end
    end

    def span_processor(options)
      endpoint = options.fetch(:endpoint, "http://localhost:4318").chomp("/")
      exporter = options[:exporter] || OpenTelemetry::Exporter::OTLP::Exporter.new(endpoint: "#{endpoint}/v1/traces")
      redacting = RedactingExporter.new(exporter, options[:rules] || Hash.new(nil))
      export = OpenTelemetry::SDK::Trace::Export
      processor = options.fetch(:batch, true) ? export::BatchSpanProcessor : export::SimpleSpanProcessor
      processor.new(redacting)
    end

    def tracer = OpenTelemetry.tracer_provider.tracer("benchdog")

    # Adds a flag check to the current span. Give it to Benchdog::Client as `on_evaluation`.
    def flag_checked(key, variation)
      OpenTelemetry::Trace.current_span.set_attribute("feature_flag.#{key}", variation.to_s)
    end

    # The ids of the current span, for a log line.
    def log_fields
      span = OpenTelemetry::Trace.current_span.context
      return {} unless span.valid?

      { "trace_id" => span.hex_trace_id, "span_id" => span.hex_span_id }
    end

    # A Rails log tag: `config.log_tags = [->(_) { Benchdog::Otel.log_tag }]`.
    def log_tag = log_fields.map { |k, v| "#{k}=#{v}" }.join(" ")

    # Adds the trace headers to a CORS allow-headers list.
    def cors_allow_headers(existing)
      lower = existing.map(&:downcase)
      existing + TRACE_HEADERS.reject { |h| lower.include?(h) }
    end

    # Runs the block in the trace context of incoming request headers.
    # The block gets the context.
    def with_incoming_context(headers, &)
      carrier = headers.to_h { |k, v| [k.to_s.downcase, v.to_s] }
      OpenTelemetry::Context.with_current(OpenTelemetry.propagation.extract(carrier), &)
    end

    # Enqueues a job in a producer span. The payload carries the trace context.
    def enqueue_job(name, data)
      tracer.in_span("send #{name}", kind: :producer) do
        carrier = Hash.new(nil)
        OpenTelemetry.propagation.inject(carrier)
        yield data.merge(JOB_CONTEXT_KEY => carrier)
      end
    end

    # Runs a job in a consumer span: a child of the producer span of the payload, with a link to it.
    def run_job(name, data, &)
      parent = OpenTelemetry.propagation.extract(data[JOB_CONTEXT_KEY] || Hash.new(nil))
      producer = OpenTelemetry::Trace.current_span(parent).context
      links = producer.valid? ? [OpenTelemetry::Trace::Link.new(producer)] : Array.new(0)
      OpenTelemetry::Context.with_current(parent) do
        tracer.in_span("process #{name}", kind: :consumer, links: links, &)
      end
    end

    # A span exporter that redacts the attributes of each span before the export.
    class RedactingExporter
      def initialize(inner, rules)
        @inner = inner
        @rules = rules
      end

      def export(spans, timeout: nil)
        clean = spans.map do |span|
          span.dup.tap { |copy| copy.attributes = Observe.redact((span.attributes || {}).to_h, @rules).freeze }
        end
        @inner.export(clean, timeout: timeout)
      end

      def force_flush(timeout: nil) = @inner.force_flush(timeout: timeout)
      def shutdown(timeout: nil) = @inner.shutdown(timeout: timeout)
    end
  end
end
