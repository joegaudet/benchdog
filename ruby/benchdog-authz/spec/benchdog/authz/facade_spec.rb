# frozen_string_literal: true

RSpec.describe Benchdog::Authz::Facade do
  let(:policy) { { "roles" => { "viewer" => { "permissions" => ["doc.read"] } }, "rules" => [] } }
  let(:val) { { "id" => "val", "kind" => "user", "roles" => [], "attributes" => {} } }
  let(:store) { Benchdog::Authz::MemoryGrantStore.new }
  let(:authz) { Benchdog::Authz.create(engine: Benchdog::Authz::MemoryEngine.new(policy), grants: store) }

  it "merges the store grants for the tenant of the resource (SPEC 11.4)" do
    store.grant({ "subject" => "val", "role" => "viewer", "tenant" => "t1" })
    expect(authz.can(val, "read", { "kind" => "doc", "tenant" => "t1", "attributes" => {} })["allow"]).to be(true)
    expect(authz.can(val, "read", { "kind" => "doc", "tenant" => "t2", "attributes" => {} })["allow"]).to be(false)
  end

  it "gives ERROR, never an allow, when the engine fails" do
    broken = Benchdog::Authz.create(engine: Object.new)
    expect(broken.can(val, "read",
                      { "kind" => "doc", "attributes" => {} })).to eq("allow" => false, "reason" => "ERROR")
  end

  it "plans by tenant (scope) in agreement with can" do
    store.grant({ "subject" => "val", "role" => "viewer", "tenant" => "t1" })
    plan = authz.scope(val, "read", "doc")
    docs = [{ "kind" => "doc", "id" => "a", "tenant" => "t1", "attributes" => {} },
            { "kind" => "doc", "id" => "b", "tenant" => "t2", "attributes" => {} }]
    expect(docs.select { |d| Benchdog::Authz.evaluate_plan(plan, d) }.map { |d| d["id"] }).to eq(["a"])
  end
end
