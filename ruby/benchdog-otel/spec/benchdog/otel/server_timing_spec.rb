# frozen_string_literal: true

RSpec.describe Benchdog::Otel::ServerTiming do
  let(:html) { { "content-type" => "text/html; charset=utf-8" } }

  before { configure_otel }

  def respond(headers)
    app = described_class.new(->(_env) { [200, headers, ["<html></html>"]] })
    Benchdog::Otel.tracer.in_span("GET /checkout", kind: :server) { app.call({}) }
  end

  def traceparent = %(traceparent;desc="00-#{spans.first.hex_trace_id}-#{spans.first.hex_span_id}-01")

  it "adds the traceparent of the current span to an HTML response" do
    _status, headers, body = respond(html.dup)
    expect(headers["server-timing"]).to eq(traceparent)
    expect(body).to eq(["<html></html>"])
  end

  it "keeps the Server-Timing entries of the app" do
    _status, headers, = respond({ "Content-Type" => "text/html", "Server-Timing" => "db;dur=53" })
    expect(headers["Server-Timing"]).to eq("db;dur=53, #{traceparent}")
  end

  it "adds nothing to a JSON response, or with no span" do
    _status, headers, = respond({ "content-type" => "application/json" })
    expect(headers.keys).to eq(["content-type"])
    _status, headers, = described_class.new(->(_env) { [200, html.dup, []] }).call({})
    expect(headers.keys).to eq(["content-type"])
  end
end
