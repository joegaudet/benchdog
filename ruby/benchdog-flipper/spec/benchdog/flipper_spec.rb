# frozen_string_literal: true

RSpec.describe Benchdog::Flipper do
  let(:flipper) { Flipper.new(Flipper::Adapters::Memory.new) }
  let(:store) { Benchdog::MemoryStore.new }

  it "copies each feature and each gate into the store, with an audit entry" do
    flipper.enable(:everyone)
    flipper.enable_actor(:beta, Flipper::Actor.new("user:1"))
    flipper.enable_group(:beta, :staff)
    flipper.enable_expression(:beta, Flipper.property(:plan).eq("pro"))
    flipper.enable_percentage_of_time(:sometimes, 10)

    expect(described_class.import(flipper, store: store, environment: "production")).to eq(%w[beta everyone sometimes])
    expect(store.load("production")["flags"]).to eq(
      "everyone" => { "key" => "everyone", "gates" => { "boolean" => true } },
      "beta" => { "key" => "beta", "gates" => { "actors" => ["user:1"], "groups" => ["staff"],
                                                "expression" => { "Equal" => [{ "Property" => ["plan"] }, "pro"] } } },
      "sometimes" => { "key" => "sometimes", "gates" => { "percentageOfTime" => 10 } }
    )
    expect(store.audit_log("production").map { |e| [e["action"], e["source"]] }.uniq).to eq([%w[flag.create external]])
  end

  it "gives the same actors a 25% rollout after the import" do
    flipper.enable_percentage_of_actors(:checkout, 25)
    described_class.import(flipper, store: store, environment: "production")
    client = Benchdog::Client.new(store: store, environment: "production")

    ids = (1..2000).map { |i| "user:#{i}" }
    in_flipper = ids.select { |id| flipper.enabled?(:checkout, Flipper::Actor.new(id)) }
    expect(ids.select { |id| client.enabled?("checkout", { "id" => id }) }).to eq(in_flipper)
    expect(in_flipper.size).to be_within(100).of(500)
  end
end
