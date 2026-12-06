# frozen_string_literal: true

require "benchdog"
require "opentelemetry/sdk"
require "opentelemetry/exporter/otlp"
require "opentelemetry-logs-sdk"
require "opentelemetry-exporter-otlp-logs"
require_relative "otel/code"
require_relative "otel/controllers"
require_relative "otel/server_timing"

module Benchdog
  # A thin Benchdog layer on the OpenTelemetry Ruby SDK. Add the contrib instrumentations of your
  # host and jobs in the block of `configure` (Rails, Sidekiq, ActiveJob, ...).
  module Otel
    TRACE_HEADERS = %w[traceparent tracestate baggage].freeze
    JOB_CONTEXT_KEY = "_benchdog_trace"
    # The settings of the code origin and of the error records. `configure` sets them.
    Settings = Data.define(:code_origin, :log_code_origin, :context_lines, :project_root, :rules)
    # The log levels that get the code origin with `log_code_origin: :warn`.
    WARN_LEVELS = %w[warn warning error fatal unknown].freeze
    # The exceptions that have an error record, so that each one gets only one.
    REPORTED = ObjectSpace::WeakMap.new

    module_function

    # Configures the SDK: the Benchdog resource, OTLP/HTTP export of spans and logs with redaction
    # (OBSERVE.md 4), the code origin and the error records (OBSERVE.md 11).
    #
    #   Benchdog::Otel.configure(service: "shop", environment: "production") do |c|
    #     c.use "OpenTelemetry::Instrumentation::Rails"
    #   end
    #
    # Options: `release:` (service.version), `endpoint:` (the OTLP/HTTP base URL, default
    # http://localhost:4318), `rules:` (the Observe rules), `exporter:` and `log_exporter:` (in
    # place of the OTLP exporters, for tests), `batch:` (default true; false exports each span and
    # record at once), `code_origin:` (default true), `log_code_origin:` (:warn, :all or false),
    # `context_lines:` (default true), `repository_url:` and `commit:` (default from the
    # environment) and `project_root:` (default Rails.root or the current folder).
    def configure(service:, environment:, **options, &block)
      @settings = settings_for(options)
      attributes = resource_attributes(service, environment, options)
      processor = span_processor(options)
      logs = log_processor(options)
      OpenTelemetry::SDK.configure do |c|
        c.resource = OpenTelemetry::SDK::Resources::Resource.create(attributes)
        c.add_span_processor(processor)
        c.add_log_record_processor(logs)
        block&.call(c)
      end
      Controllers.install if defined?(::ActiveSupport::Notifications)
    end

    def settings = @settings ||= settings_for({})

    def settings_for(options)
      root = options.fetch(:project_root) { defined?(::Rails) && ::Rails.respond_to?(:root) && ::Rails.root }
      Settings.new(code_origin: options.fetch(:code_origin, true),
                   log_code_origin: options.fetch(:log_code_origin, :warn),
                   context_lines: options.fetch(:context_lines, true), rules: options[:rules] || Hash.new(nil),
                   project_root: "#{File.expand_path((root || Dir.pwd).to_s)}/")
    end

    # The service, the release and the release code (OBSERVE.md 11.1, FR-11).
    def resource_attributes(service, environment, options)
      attributes = { "service.name" => service, "deployment.environment.name" => environment }
      attributes["service.version"] = options[:release] if options[:release]
      code = Observe.release_code(ENV.to_h)
      repository = Observe.https_remote(options.fetch(:repository_url, code["repositoryUrl"]).to_s)
      commit = options.fetch(:commit, code["commit"]).to_s
      attributes["vcs.repository.url.full"] = repository if repository
      attributes["vcs.ref.head.revision"] = commit.downcase if Observe::COMMIT.match?(commit)
      attributes
    end

    def span_processor(options)
      exporter = options[:exporter] ||
                 OpenTelemetry::Exporter::OTLP::Exporter.new(endpoint: "#{endpoint(options)}/v1/traces")
      redacting = RedactingExporter.new(exporter, options[:rules] || Hash.new(nil))
      export = OpenTelemetry::SDK::Trace::Export
      processor = options.fetch(:batch, true) ? export::BatchSpanProcessor : export::SimpleSpanProcessor
      processor.new(redacting)
    end

    # The error records leave redacted: Code.error_attributes applies the rules.
    def log_processor(options)
      exporter = options[:log_exporter] ||
                 OpenTelemetry::Exporter::OTLP::Logs::LogsExporter.new(endpoint: "#{endpoint(options)}/v1/logs")
      export = OpenTelemetry::SDK::Logs::Export
      processor = options.fetch(:batch, true) ? export::BatchLogRecordProcessor : export::SimpleLogRecordProcessor
      processor.new(exporter)
    end

    def endpoint(options) = options.fetch(:endpoint, "http://localhost:4318").chomp("/")

    def tracer = OpenTelemetry.tracer_provider.tracer("benchdog")

    # Adds a flag check to the current span. Give it to Benchdog::Client as `on_evaluation`.
    def flag_checked(key, variation)
      OpenTelemetry::Trace.current_span.set_attribute("feature_flag.#{key}", variation.to_s)
    end

    # The ids of the current span for a log line, and the caller at the levels of
    # `log_code_origin` (FR-13). `log_fields` with no level gives the ids only.
    def log_fields(level = nil) = fields_at(level, caller_locations(1, 1) || [])

    # A Rails log tag: `config.log_tags = [->(_) { Benchdog::Otel.log_tag }]`.
    def log_tag(level = nil) = fields_at(level, caller_locations(1, 1) || []).map { |k, v| "#{k}=#{v}" }.join(" ")

    def fields_at(level, locations)
      # @type var fields: Hash[String, untyped]
      fields = {}
      span = OpenTelemetry::Trace.current_span.context
      fields.merge!("trace_id" => span.hex_trace_id, "span_id" => span.hex_span_id) if span.valid?
      location = locations.first
      if location && log_level?(level)
        file = Code.relative(Code.file_of(location), settings.project_root)
        fields.merge!(Code.attributes(location.label.to_s, file, location.lineno))
      end
      fields
    end

    def log_level?(level)
      case settings.log_code_origin
      when :all, "all" then true
      when false, nil then false
      else level.is_a?(Integer) ? level >= 2 : WARN_LEVELS.include?(level.to_s.downcase)
      end
    end

    # The code origin of the caller, under the frames of the SDK (FR-12, DEC-5). It reads a few
    # frames first: the app calls `traced` itself in most cases (NFR-2).
    def caller_origin
      return {} unless settings.code_origin

      root = settings.project_root
      origin = Code.origin(caller_locations(1, 4) || [], root)
      origin.empty? ? Code.origin(caller_locations(5, Code::ORIGIN_DEPTH) || [], root) : origin
    end

    # Runs the block in a span with the code origin of the caller. The block gets the span.
    #
    #   Benchdog::Otel.traced("PaymentService.charge") { charge(order) }
    def traced(name, attributes: {}, kind: :internal, &block)
      tracer.in_span(name, attributes: attributes.merge(caller_origin), kind: kind) do |span|
        with_error_record(span) { block.call(span) }
      end
    end

    # Writes the error record of an exception in a span (FR-14): an error log record that the
    # server groups into an issue (OBSERVE.md 6). Each exception gets one record.
    def write_error_record(error, span = OpenTelemetry::Trace.current_span)
      return if REPORTED.key?(error)

      REPORTED[error] = true
      attributes = Code.error_attributes(error, settings)
      OpenTelemetry.logger_provider.logger(name: "benchdog").on_emit(
        timestamp: Time.now, severity_text: "ERROR", severity_number: 17, attributes: attributes,
        body: "#{attributes['exception.type']}: #{attributes['exception.message']}",
        context: OpenTelemetry::Trace.context_with_span(span)
      )
    end

    def with_error_record(span)
      yield
    rescue StandardError => e
      write_error_record(e, span)
      raise
    end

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
    # The span has the code origin of the caller.
    def run_job(name, data, &block)
      parent = OpenTelemetry.propagation.extract(data[JOB_CONTEXT_KEY] || Hash.new(nil))
      producer = OpenTelemetry::Trace.current_span(parent).context
      links = producer.valid? ? [OpenTelemetry::Trace::Link.new(producer)] : Array.new(0)
      origin = caller_origin
      OpenTelemetry::Context.with_current(parent) do
        tracer.in_span("process #{name}", kind: :consumer, links: links, attributes: origin) do |span|
          with_error_record(span) { block.call(span) }
        end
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
