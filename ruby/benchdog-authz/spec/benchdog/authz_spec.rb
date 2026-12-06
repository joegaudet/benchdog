# frozen_string_literal: true

RSpec.describe Benchdog::Authz do
  it "follows spec/AUTHZ_VERSION" do
    expect(described_class::AUTHZ_SPEC_VERSION).to eq(AuthzVectors.spec_version)
  end

  describe "spec/vectors/authz/decide.json" do
    let(:policy) { AuthzVectors.read("decide").fetch("policy") }

    AuthzVectors.read("decide").fetch("cases").each do |c|
      it c.fetch("name") do
        got = described_class.decide(policy, c.fetch("principal"), c.fetch("action"),
                                     c.fetch("resource"), c.fetch("context"))
        expect(got).to eq(c.fetch("expect"))
      end
    end
  end

  describe "spec/vectors/authz/plan.json" do
    let(:policy) { AuthzVectors.read("plan").fetch("policy") }

    AuthzVectors.read("plan").fetch("cases").each do |c|
      it c.fetch("name") do
        plan = described_class.plan(policy, c.fetch("principal"), c.fetch("action"),
                                    c.fetch("kind"), c.fetch("context"))
        kind = plan.is_a?(String) ? plan : "condition"
        expect(kind).to eq(c.dig("expect", "plan")) unless c.dig("expect", "plan") == "condition"
        matches = c.fetch("resources").select { |r| described_class.evaluate_plan(plan, r) }.map { |r| r["id"] }
        expect(matches).to eq(c.dig("expect", "matches"))
      end
    end
  end

  describe "spec/vectors/authz/merge.json" do
    AuthzVectors.read("merge").fetch("cases").each do |c|
      it c.fetch("name") do
        expect(described_class.effective_roles(c.fetch("principal"), c.fetch("claimRoles"), c.fetch("grants"),
                                               c.fetch("target"))).to eq(c.fetch("roles"))
      end
    end
  end

  describe "spec/vectors/authz/claims.json" do
    AuthzVectors.read("claims").fetch("cases").each do |c|
      it c.fetch("name") do
        expect(Benchdog::Authz::Claims.map(c.fetch("idp"), c.fetch("claims"), c.fetch("config", {})))
          .to eq(c.fetch("expect"))
      end
    end
  end

  describe "spec/vectors/authz/audit.json" do
    AuthzVectors.read("audit").fetch("entries").each do |e|
      it "hashes #{e.fetch('name')}" do
        expect(Benchdog::Audit.canonical_json(e.fetch("entry"))).to eq(e.fetch("canonical"))
        expect(Benchdog::Audit.hash_entry(e.fetch("entry"))).to eq(e.fetch("hash"))
      end
    end
    AuthzVectors.read("audit").fetch("chains").each do |c|
      it "verifies #{c.fetch('name')}" do
        expect(Benchdog::Audit.verify_chain(c.fetch("entries"))).to eq(c.fetch("expect"))
      end
    end
  end
end
