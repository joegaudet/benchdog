# frozen_string_literal: true

# NFR-2: the code origin adds 30 µs or less at p50 to a request with one entry span.
RSpec.describe Benchdog::Otel, ".caller_origin" do
  # Drops the spans: the benchmark measures the layer, not an exporter.
  let(:null_exporter) do
    Class.new do
      def export(*) = OpenTelemetry::SDK::Trace::Export::SUCCESS
      def force_flush(*) = OpenTelemetry::SDK::Trace::Export::SUCCESS
      def shutdown(*) = OpenTelemetry::SDK::Trace::Export::SUCCESS
    end.new
  end

  # The p50 time of one traced span in µs, of 10,000 calls.
  def p50(code_origin:)
    Benchdog::Otel.configure(service: "bench", environment: "test", exporter: null_exporter, batch: false,
                             code_origin: code_origin)
    times = Array.new(10_000) do
      start = Process.clock_gettime(Process::CLOCK_MONOTONIC, :float_microsecond)
      Benchdog::Otel.traced("request") { nil }
      Process.clock_gettime(Process::CLOCK_MONOTONIC, :float_microsecond) - start
    end
    times.sort[times.length / 2]
  end

  it "costs 30 µs or less at p50 for a request with one entry span (NFR-2)" do
    p50(code_origin: true) # A warm-up run.
    without = p50(code_origin: false)
    with = p50(code_origin: true)
    text = format("code origin p50: %<with>.1f µs with, %<without>.1f µs without, %<diff>.1f µs added",
                  with: with, without: without, diff: with - without)
    RSpec.configuration.reporter.message(text)
    expect(with - without).to be <= 30
  end
end
