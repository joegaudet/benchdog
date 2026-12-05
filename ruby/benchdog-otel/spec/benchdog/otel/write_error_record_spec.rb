# frozen_string_literal: true

require "json"

RSpec.describe Benchdog::Otel, ".write_error_record" do
  let(:rules) { { "redact" => [{ "id" => "stripe", "pattern" => "sk_live_[A-Za-z0-9]+", "action" => "mask" }] } }
  let(:function) { RUBY_VERSION >= "3.4" ? "PaymentService#charge" : "charge" }

  # Charges an unpaid order with the payment service of a release, in a traced span.
  def charge(release, **options)
    configure_otel(project_root: fixture(release), rules: rules, **options)
    load fixture(release, "app/services/payment_service.rb")
    described_class.traced("PaymentService.charge") { PaymentService.new.charge({ total: 30 }) }
  rescue PaymentDeclined
    logs.last
  end

  def frames(record) = JSON.parse(record.attributes["benchdog.frames"])

  it "writes an error record with the frame that raised first, and its context lines" do
    record = charge("shop")
    span = spans.first
    expect([record.trace_id, record.span_id]).to eq([span.trace_id, span.span_id])
    expect([record.severity_text, record.severity_number]).to eq(["ERROR", 17])
    expect(record.attributes.slice("exception.type", "exception.message"))
      .to eq("exception.type" => "PaymentDeclined", "exception.message" => "Your card was declined.")
    expect(record.attributes["exception.stacktrace"]).to include("app/services/payment_service.rb:27")
    expect(frames(record).first).to eq(
      "function" => function, "file" => "app/services/payment_service.rb", "line" => 27, "inApp" => true,
      "context" => { "start" => 24, "hit" => 27, "lines" => [
        "    total = order.fetch(:total, 0)",
        "    # The test key of the fixture: a redaction rule removes it.",
        '    api_key = "[REDACTED]"',
        '    raise PaymentDeclined, "Your card was declined." unless order[:paid] && api_key',
        ""
      ] }
    )
  end

  it "marks the library frames, and gives the fingerprint of the core" do
    record = charge("shop")
    list = frames(record)
    library = %r{/gems/|/lib/ruby/|/benchdog(-otel)?/lib/benchdog/}
    expect(list.reject { |f| f["inApp"] }.map { |f| f["file"] }).to all(match(library))
    expect(list.reject { |f| f["inApp"] }.map { |f| f.key?("context") }.uniq).to eq([false])
    error = { "type" => "PaymentDeclined", "message" => "Your card was declined.", "frames" => list }
    expect(record.attributes["benchdog.fingerprint"]).to eq(Benchdog::Observe.fingerprint(error))
  end

  it "gives one fingerprint for the same error from two releases with other line numbers" do
    first = charge("shop")
    second = charge("shop-1.3")
    expect([frames(first).first["line"], frames(second).first["line"]]).to eq([27, 30])
    expect(second.attributes["benchdog.fingerprint"]).to eq(first.attributes["benchdog.fingerprint"])
  end

  it "sends no context lines with context_lines: false" do
    record = charge("shop", context_lines: false)
    expect(frames(record).map { |f| f.key?("context") }.uniq).to eq([false])
  end

  it "writes one record for an error that leaves a job span and a traced span" do
    configure_otel(project_root: fixture("shop"), rules: rules)
    load fixture("shop", "app/services/payment_service.rb")
    expect do
      described_class.run_job("charge", {}) do
        described_class.traced("PaymentService.charge") { PaymentService.new.charge({}) }
      end
    end.to raise_error(PaymentDeclined)
    expect(logs.map { |l| l.attributes["exception.type"] }).to eq(["PaymentDeclined"])
    expect(logs.first.span_id).to eq(spans.find { |s| s.name == "PaymentService.charge" }.span_id)
    expect(spans.map { |s| s.status.code }).to eq([OpenTelemetry::Trace::Status::ERROR] * 2)
  end
end
