# frozen_string_literal: true

require "json"
require_relative "../../support/shop_app"

RSpec.describe Benchdog::Otel::Controllers do
  let(:rules) { { "redact" => [{ "id" => "stripe", "pattern" => "sk_live_[A-Za-z0-9]+", "action" => "mask" }] } }

  # The project root is Rails.root by default, so no spec gives project_root.
  def post_order(paid:, **options)
    configure_otel(rules: rules, **options)
    load fixture("shop", "app/services/payment_service.rb")
    Rack::MockRequest.new(ShopApp).post("/orders", params: { paid: paid ? "1" : "0" })
  end

  def server_span = spans.find { |s| s.kind == :server }

  it "puts the controller action on the server span" do
    expect(post_order(paid: true).status).to eq(201)
    expect(code_of(server_span.attributes).slice("code.function.name", "code.file.path", "code.line.number"))
      .to eq("code.function.name" => "OrdersController#create",
             "code.file.path" => "app/controllers/orders_controller.rb", "code.line.number" => 42)
  end

  it "sets no code origin with code_origin: false" do
    post_order(paid: true, code_origin: false)
    expect(server_span.attributes.keys & %w[code.function.name code.file.path code.line.number]).to eq([])
  end

  it "writes an error record for an exception of the action, in the server span" do
    expect(post_order(paid: false).status).to eq(500)
    record = logs.find { |l| l.attributes["exception.type"] == "PaymentDeclined" }
    expect([record.trace_id, record.span_id]).to eq([server_span.trace_id, server_span.span_id])
    frames = JSON.parse(record.attributes["benchdog.frames"])
    expect(frames.first.slice("file", "line", "inApp")).to eq(
      "file" => "app/services/payment_service.rb", "line" => 27, "inApp" => true
    )
    expect(frames.first["context"].slice("start", "hit")).to eq("start" => 24, "hit" => 27)
    in_app = frames.select { |f| f["inApp"] }.map { |f| f["file"] }
    expect(in_app).to include("app/controllers/orders_controller.rb")
    expect([logs.size, frames.first["context"]["lines"][2]]).to eq([1, '    api_key = "[REDACTED]"'])
  end
end
