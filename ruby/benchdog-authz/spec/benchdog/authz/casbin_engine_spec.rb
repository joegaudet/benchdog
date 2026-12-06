# frozen_string_literal: true

require "benchdog/authz/engines/casbin"

RSpec.describe Benchdog::Authz::CasbinEngine do
  engine_vectors("casbin") { |policy| described_class.new(policy) }

  describe "the default Casbin model" do
    it "has a priority effect and the Benchdog matcher" do
      expect(described_class::DEFAULT_MODEL).to include("e = priority(p.eft) || deny")
      expect(described_class::DEFAULT_MODEL).to include("keyMatch(r.perm, p.perm)")
    end

    it "writes deny rules, then roles, then the permission row, then allow rules" do
      rows = described_class.policy_rows(
        { "roles" => { "b" => { "permissions" => ["x.read"] }, "a" => { "permissions" => ["x.*"] } },
          "rules" => [{ "name" => "z", "effect" => "allow", "permissions" => ["x.read"], "when" => true },
                      { "name" => "y", "effect" => "deny", "permissions" => ["x.read"], "when" => false }] }
      )
      expect(rows).to eq([%w[000000 rule:y x.read deny], %w[000001 role:a x.* allow], %w[000002 role:b x.read allow],
                          %w[000003 permission * allow], %w[000004 rule:z x.read allow]])
    end
  end

  it "does not write decisions to the casbin-ruby logger" do
    engine = described_class.new({ "roles" => {}, "rules" => [] })
    log = StringIO.new
    previous = Casbin::Config.logger
    Casbin::Config.logger = Logger.new(log)
    principal = { "id" => "u1", "kind" => "user", "roles" => [], "attributes" => {} }
    expect(engine.check(principal, "read", { "kind" => "x", "attributes" => {} })["reason"]).to eq("NO_MATCH")
    expect(log.string).to eq("")
  ensure
    Casbin::Config.logger = previous
  end
end
