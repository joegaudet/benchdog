# frozen_string_literal: true

# Configures the layer with in-memory exporters, and reads what they got. The exporters are
# constants: the OpenTelemetry Rails instrumentation keeps the tracer of the first configure.
module OtelHelpers
  FIXTURES = File.expand_path("../fixtures", __dir__)
  SPANS = OpenTelemetry::SDK::Trace::Export::InMemorySpanExporter.new
  LOGS = OpenTelemetry::SDK::Logs::Export::InMemoryLogRecordExporter.new

  def configure_otel(**, &)
    SPANS.reset
    LOGS.reset
    Benchdog::Otel.configure(service: "shop-api", environment: "production", exporter: SPANS,
                             log_exporter: LOGS, batch: false, **, &)
  end

  def spans = SPANS.finished_spans
  def logs = LOGS.emitted_log_records
  def fixture(*parts) = File.join(FIXTURES, *parts)

  # The code.* attributes of a span or a log record.
  def code_of(attributes) = attributes.to_h.select { |key, _| key.start_with?("code.") }
end
