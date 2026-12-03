# frozen_string_literal: true

RSpec.describe Benchdog::Client do
  let(:store) { Benchdog::MemoryStore.new }
  let(:who) { { "actor" => { "id" => "test" }, "source" => "code" } }

  def put(flag) = store.write("production", { "kind" => "putFlag", "flag" => flag }, who)

  it "evaluates from a snapshot, and sees a change after a refresh" do
    put({ "key" => "beta", "gates" => { "actors" => ["user:1"] } })
    client = described_class.new(store: store, environment: "production")
    put({ "key" => "beta", "gates" => { "boolean" => true } })

    expect([client.enabled?("beta", { "id" => "user:1" }), client.enabled?("beta", { "id" => "user:2" })])
      .to eq([true, false])
    client.refresh
    expect(client.enabled?("beta", { "id" => "user:2" })).to be(true)
  end

  it "gives the value of a flag, or the default" do
    variations = [{ "key" => "low", "value" => 1 }, { "key" => "high", "value" => 9 }]
    put({ "key" => "limit", "type" => "number", "variations" => variations,
          "offVariation" => "low", "onVariation" => "high", "gates" => { "boolean" => true } })
    client = described_class.new(store: store, environment: "production")
    expect([client.value("limit", nil, 0), client.value("nope", nil, 0)]).to eq([9, 0])
  end

  it "uses the groups and the snapshot" do
    put({ "key" => "staff-only", "gates" => { "groups" => ["staff"] } })
    client = described_class.new(store: store, environment: "production",
                                 groups: { "staff" => ->(actor) { actor["id"] == "user:1" } })
    expect(client.enabled?("staff-only", { "id" => "user:1" })).to be(true)
    expect(client.snapshot["flags"].keys).to eq(["staff-only"])
  end

  it "calls on_evaluation with the key and the variation" do
    seen = []
    put({ "key" => "a", "gates" => { "boolean" => true } })
    client = described_class.new(store: store, environment: "production", on_evaluation: ->(k, v) { seen << [k, v] })
    client.enabled?("a")
    client.enabled?("missing")
    expect(seen).to eq([%w[a on], ["missing", nil]])
  end
end
