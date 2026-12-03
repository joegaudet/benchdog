# frozen_string_literal: true

require_relative "../../fixtures/benchdog_events"

RSpec.describe Benchdog::Observe::Tracker do
  let(:sent) { [] }
  let(:schema) do
    { "events" => { "checkout.completed" => { "properties" => { "order_id" => { "type" => "string" } },
                                              "required" => ["order_id"] } } }
  end
  let(:clock) { -> { Time.utc(2026, 12, 3, 10) } }

  def keys(record) = record.fetch("attributes").map { |a| a.fetch("key") }

  it "sends an event record with the identity" do
    tracker = described_class.new(send: ->(r) { sent << r }, clock: clock,
                                  identity: -> { { "actor" => "user:1", "anonymousId" => nil, "session" => nil } })
    expect(tracker.track("checkout.completed", { "order_id" => "o-1" })).to eq(:sent)
    expect(sent.map { |r| [r["eventName"], r["timeUnixNano"], keys(r)] })
      .to eq([["checkout.completed", "1796292000000000000", %w[order_id user.id]]])
  end

  it "checks the schema, and counts the rejects" do
    tracker = described_class.new(send: ->(r) { sent << r }, schema: schema, clock: clock)
    expect(tracker.track("checkout.completed", {})).to eq(:rejected)
    expect(tracker.track("other")).to eq(:rejected)
    expect(sent).to eq([])
    expect(tracker.rejects).to eq("checkout.completed REQUIRED /order_id" => 1, "other UNKNOWN_EVENT " => 1)
  end

  it "redacts the properties" do
    rules = { "redact" => [{ "id" => "k", "keys" => ["email"], "action" => "drop" }] }
    tracker = described_class.new(send: ->(r) { sent << r }, rules: rules, clock: clock)
    tracker.track("signup", { "email" => "a@b.co", "plan" => "pro" })
    expect(keys(sent.first)).to eq(["plan"])
  end

  it "sends an event of a generated class" do
    tracker = described_class.new(send: ->(r) { sent << r }, clock: clock)
    expect(tracker.track_event(BenchdogEvents::CheckoutCompleted.new(order_id: "o-1", total: 2, plan: "pro")))
      .to eq(:sent)
    expect(sent.map { |r| [r["eventName"], keys(r)] }).to eq([["checkout.completed", %w[order_id plan total]]])
  end

  it "needs the required properties of a generated class" do
    expect { BenchdogEvents::CheckoutCompleted.new(total: 2) }.to raise_error(ArgumentError, /order_id/)
  end
end
