# frozen_string_literal: true

RSpec.describe Benchdog::Otel do
  let(:browser_trace) { "0af7651916cd43dd8448eb211c80319c" }
  let(:browser_span) { "b7ad6b7169203331" }

  let(:exporter) { OpenTelemetry::SDK::Trace::Export::InMemorySpanExporter.new }
  let(:spans) { exporter.finished_spans }

  before do
    described_class.configure(
      service: "shop-api", environment: "production", release: "2.0.0", exporter: exporter, batch: false,
      rules: { "redact" => [{ "id" => "mail", "detect" => ["email"], "action" => "mask" }] }
    )
  end

  # A request from a browser click: a flag check, a log line and a job, then the worker.
  def flags
    store = Benchdog::MemoryStore.new
    flag = { "key" => "new-checkout", "gates" => { "boolean" => true } }
    audit = { "actor" => { "id" => "seed" }, "source" => "code" }
    store.write("production", { "kind" => "putFlag", "flag" => flag }, audit)
    Benchdog::Client.new(store: store, environment: "production", on_evaluation: described_class.method(:flag_checked))
  end

  def click_to_job(browser_trace, browser_span)
    flags = self.flags
    queue = []
    fields = nil
    described_class.with_incoming_context({ "Traceparent" => "00-#{browser_trace}-#{browser_span}-01" }) do
      described_class.tracer.in_span("POST /checkout", kind: :server) do |span|
        span.set_attribute("enduser.email", "joe@example.com")
        flags.enabled?("new-checkout")
        fields = described_class.log_fields
        described_class.enqueue_job("send-receipt", { "order" => 7 }) { |payload| queue << payload }
      end
    end
    described_class.run_job("send-receipt", queue.first) { nil }
    fields
  end

  def parent_name(span, browser_span)
    parent = span.parent_span_id.unpack1("H*")
    return "browser click" if parent == browser_span

    spans.find { |s| s.span_id == span.parent_span_id }&.name || "root"
  end

  it "keeps one trace from the browser click, through the request, to the job" do
    click_to_job(browser_trace, browser_span)
    tree = spans.map { |s| "#{s.name} #{s.kind} #{parent_name(s, browser_span)}" }
    expect(tree).to eq(["send send-receipt producer POST /checkout", "POST /checkout server browser click",
                        "process send-receipt consumer send send-receipt"])
    expect(spans.map(&:hex_trace_id).uniq).to eq([browser_trace])
    job = spans.find { |s| s.name == "process send-receipt" }
    expect(job.links.map { |l| l.span_context.hex_span_id }).to eq([spans.first.hex_span_id])
  end

  it "adds the flag checks to the span, redacts before the export, and gives the log fields" do
    fields = click_to_job(browser_trace, browser_span)
    server = spans.find { |s| s.name == "POST /checkout" }
    expect(server.attributes).to eq("enduser.email" => "[REDACTED]", "feature_flag.new-checkout" => "on")
    expect(fields).to eq("trace_id" => browser_trace, "span_id" => server.hex_span_id)
    expect(described_class.log_tag).to eq("")
  end

  it "has the resource of the app, and the CORS headers" do
    click_to_job(browser_trace, browser_span)
    attributes = spans.first.resource.attribute_enumerator.to_h
    expect(attributes.slice("service.name", "deployment.environment.name", "service.version"))
      .to eq("service.name" => "shop-api", "deployment.environment.name" => "production", "service.version" => "2.0.0")
    expect(described_class.cors_allow_headers(%w[content-type traceparent]))
      .to eq(%w[content-type traceparent tracestate baggage])
  end
end
