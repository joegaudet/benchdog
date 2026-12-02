# frozen_string_literal: true

require "securerandom"
require "benchdog"

# The store contract (packages/store-tests in TypeScript), as RSpec shared examples:
#
#   RSpec.describe MyStore do
#     it_behaves_like "a Benchdog store", MyStore::CAPABILITIES do
#       let(:store) { MyStore.new }
#     end
#   end
#
# `store` MUST have no data. `env` gives a new environment name for each call; a store for one
# environment can define it again. The examples that need a capability exist only when
# `capabilities` has it.
RSpec.shared_examples "a Benchdog store" do |capabilities = Benchdog::CAPABILITIES|
  def env = "env-#{SecureRandom.hex(4)}"

  def who = { "actor" => { "id" => "user:42", "name" => "Zoë" }, "source" => "api", "reason" => "test" }

  def put(flag) = { "kind" => "putFlag", "flag" => flag }

  it "writes a change and an audit entry in one step" do
    e = env
    store.write(e, put({ "key" => "a" }), who)
    store.write(e, put({ "key" => "a", "gates" => { "boolean" => true } }), who)

    expect(store.load(e)["flags"]).to eq("a" => { "key" => "a", "gates" => { "boolean" => true } })
    log = store.audit_log(e)
    expect(log.map { |x| [x["seq"], x["action"], x["flag"]] }).to eq([[1, "flag.create", "a"], [2, "flag.update", "a"]])
    expect(log[0]["actor"]).to eq(who["actor"])
    expect(log[1]["before"]).to eq("key" => "a")
    expect(Benchdog::Audit.verify_chain(log)).to eq("valid" => true)
  end

  it "gives an empty flag set for an unknown environment" do
    set = store.load(env)
    expect(set["flags"]).to eq({})
    expect(set["segments"].to_h).to eq({})
  end

  it "changes the version on each write" do
    e = env
    v0 = store.version(e)
    store.write(e, put({ "key" => "a" }), who)
    v1 = store.version(e)
    store.write(e, { "kind" => "deleteFlag", "key" => "a" }, who)
    expect([v0, v1, store.version(e)].uniq.size).to eq(3)
  end

  it "refuses to delete a flag that does not exist, and writes no entry" do
    e = env
    expect { store.write(e, { "kind" => "deleteFlag", "key" => "nope" }, who) }.to raise_error(Benchdog::NotFoundError)
    expect(store.audit_log(e)).to eq([])
  end

  it "gives copies, so a caller cannot change the stored data" do
    e = env
    store.write(e, put({ "key" => "a" }), who)
    store.load(e)["flags"]["a"]["enabled"] = false
    expect(store.load(e)["flags"]["a"]).not_to have_key("enabled")
  end

  it "gives a gapless, valid chain under concurrent writes" do
    e = env
    Array.new(8) { |i| Thread.new { store.write(e, put({ "key" => "f#{i}" }), who) } }.each(&:join)
    log = store.audit_log(e)
    expect(log.map { |x| x["seq"] }).to eq((1..8).to_a)
    expect(Benchdog::Audit.verify_chain(log)).to eq("valid" => true)
    expect(store.load(e)["flags"].keys.sort).to eq((0..7).map { |i| "f#{i}" })
  end

  if capabilities.include?("environments")
    it "keeps each environment apart" do
      a = env
      b = env
      store.write(a, put({ "key" => "x" }), who)
      expect(store.load(b)["flags"]).to eq({})
      expect(store.audit_log(b)).to eq([])
    end
  end

  if capabilities.include?("segments")
    it "stores segments" do
      e = env
      expression = { "Equal" => [{ "Property" => "plan" }, "pro"] }
      store.write(e, { "kind" => "putSegment", "name" => "pro", "expression" => expression }, who)
      expect(store.load(e)["segments"]).to eq("pro" => expression)
      store.write(e, { "kind" => "deleteSegment", "name" => "pro" }, who)
      expect(store.load(e)["segments"].to_h).to eq({})
      expect(store.audit_log(e).map { |x| [x["action"], x["segment"]] })
        .to eq([%w[segment.create pro], %w[segment.delete pro]])
    end
  end

  if capabilities.include?("variants")
    it "keeps every field of a large flag, with Unicode" do
      e = env
      flag = {
        "key" => "theme",
        "type" => "object",
        "variations" => [
          { "key" => "a",
            "value" => { "label" => "Zoë 🚩", "columns" => 2, "ratio" => 0.333, "list" => [1, "two", nil] } },
          { "key" => "b", "value" => { "long" => "x" * 20_000 } }
        ],
        "offVariation" => "a",
        "onVariation" => "b",
        "gates" => { "actors" => Array.new(500) { |i| "user:#{i}" }, "percentageOfActors" => 33.333 },
        "rules" => [{ "id" => "r", "expression" => { "Segment" => "pro" },
                      "serve" => { "rollout" => [{ "variation" => "a", "weight" => 100 }] } }],
        "schedule" => [{ "at" => "2026-01-01T00:00:00Z", "set" => { "enabled" => false } }],
        "tags" => ["client"]
      }
      store.write(e, put(flag), who)
      expect(store.load(e)["flags"]["theme"]).to eq(flag)
      expect(store.audit_log(e)[0]["after"]).to eq(flag)
    end
  end
end
