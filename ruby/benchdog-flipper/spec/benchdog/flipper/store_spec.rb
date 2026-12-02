# frozen_string_literal: true

require "benchdog/spec/store_examples"
require "rack/mock"

RSpec.describe Benchdog::Flipper::Store do
  let(:adapter) { Flipper::Adapters::Memory.new }
  let(:store) { described_class.new(adapter, environment: "production") }
  let(:who) { { "actor" => { "id" => "joe" }, "source" => "api", "reason" => "test" } }

  def put(flag) = store.write("production", { "kind" => "putFlag", "flag" => flag }, who)

  it_behaves_like "a Benchdog store", described_class::CAPABILITIES do
    def env = "production"
  end

  it "has the Flipper capabilities" do
    expect(store.capabilities).to eq(%w[boolean actors groups percentageOfActors percentageOfTime expressions write])
  end

  it "reads the data that Flipper wrote" do
    flipper = Flipper.new(adapter)
    flipper.enable_actor(:search, Flipper::Actor.new("user:1"))
    flipper.enable_group(:search, :staff)
    flipper.enable_percentage_of_actors(:search, 12.5)
    flipper.enable_expression(:search, Flipper.property(:plan).eq("pro"))
    flipper.add(:empty)
    expect(store.load("production")["flags"]).to eq(
      "empty" => { "key" => "empty" },
      "search" => { "key" => "search", "gates" => {
        "actors" => ["user:1"], "groups" => ["staff"], "percentageOfActors" => 12.5,
        "expression" => { "Equal" => [{ "Property" => ["plan"] }, "pro"] }
      } }
    )
  end

  it "writes each gate into Flipper" do
    put({ "key" => "search", "gates" => { "boolean" => true, "actors" => ["user:1"], "groups" => ["staff"],
                                          "percentageOfActors" => 25, "percentageOfTime" => 5,
                                          "expression" => { "Equal" => [{ "Property" => "plan" }, "pro"] } } })
    values = Flipper.new(adapter)[:search].gate_values
    expect([values.boolean, values.actors.to_a, values.groups.to_a, values.percentage_of_actors,
            values.percentage_of_time])
      .to eq([true, ["user:1"], ["staff"], 25, 5])
    expect(values.expression).to eq("Equal" => [{ "Property" => ["plan"] }, "pro"])
  end

  it "changes only the gates that differ, so the feature is never off for a moment" do
    put({ "key" => "a", "gates" => { "actors" => %w[user:1 user:2], "percentageOfActors" => 10 } })
    allow(adapter).to receive(:clear).and_call_original
    put({ "key" => "a", "gates" => { "actors" => %w[user:2 user:3], "percentageOfActors" => 10 } })
    expect(adapter).not_to have_received(:clear)
    expect(store.load("production")["flags"]["a"]).to eq("key" => "a", "gates" => { "actors" => %w[user:2 user:3],
                                                                                    "percentageOfActors" => 10 })
  end

  it "keeps a closed gate as no gate" do
    put({ "key" => "a",
          "gates" => { "boolean" => false, "actors" => [], "percentageOfActors" => 0, "expression" => nil } })
    expect(store.load("production")["flags"]["a"]).to eq("key" => "a")
  end

  {
    "variants" => { "key" => "a", "type" => "string", "variations" => [{ "key" => "x", "value" => "x" }],
                    "offVariation" => "x", "onVariation" => "x" },
    "prerequisites" => { "key" => "a", "prerequisites" => [{ "flag" => "b", "variation" => "on" }] },
    "schedules" => { "key" => "a",
                     "schedule" => [{ "at" => "2026-01-01T00:00:00Z", "set" => { "enabled" => false } }] },
    "segments" => { "key" => "a", "gates" => { "expression" => { "Segment" => "pro" } } },
    nil => { "key" => "a", "tags" => ["client"] }
  }.each do |capability, flag|
    it "refuses a flag that needs #{capability || 'a field that Flipper does not have'}, and writes no entry" do
      expect { put(flag) }.to raise_error(Benchdog::CapabilityMissing) { |e| expect(e.capability).to eq(capability) }
      expect([store.load("production")["flags"], store.audit_log("production")]).to eq([{}, []])
    end
  end

  it "refuses the kill switch, a segment and another environment" do
    put({ "key" => "a" })
    expect { put({ "key" => "a", "enabled" => false }) }.to raise_error(Benchdog::CapabilityMissing)
    segment = { "kind" => "putSegment", "name" => "pro", "expression" => true }
    expect { store.write("production", segment, who) }.to raise_error(Benchdog::CapabilityMissing)
    expect { store.write("staging", { "kind" => "putFlag", "flag" => { "key" => "a" } }, who) }
      .to raise_error(Benchdog::CapabilityMissing) { |e| expect(e.capability).to eq("environments") }
  end

  it "gives the typed error CAPABILITY_MISSING in the admin API" do
    api = Benchdog::AdminApi.new(store: store, environments: [{ name: "production" }], backend: "flipper",
                                 authenticate: ->(_env) { { "id" => "joe" } }, role_for: ->(_user, _env) { "admin" })
    body = JSON.generate({ "flag" => { "key" => "a", "rules" => [] }, "reason" => "x" })
    response = Rack::MockRequest.new(api).put("/environments/production/flags/a", input: body)
    expect(response.status).to eq(422)
    expect(JSON.parse(response.body)["code"]).to eq("CAPABILITY_MISSING")
  end
end
