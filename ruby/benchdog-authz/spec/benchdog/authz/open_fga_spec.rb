# frozen_string_literal: true

require "benchdog/authz/engines/openfga"

RSpec.describe Benchdog::Authz::OpenFga do
  describe ".object_id_of" do
    it "escapes the characters that OpenFGA ids cannot hold" do
      expect(["invoice.*", "*", "a:b#c d%"].map { |id| described_class.object_id_of(id) })
        .to eq(["invoice.%2A", "%2A", "a%3Ab%23c%20d%25"])
    end
  end

  describe ".pattern_chain" do
    it "links a permission to each pattern that matches it (SPEC 11.1)" do
      expect(described_class.pattern_chain("invoice.read")).to eq(
        [{ "user" => "permission:invoice.%2A", "relation" => "parent", "object" => "permission:invoice.read" },
         { "user" => "permission:%2A", "relation" => "parent", "object" => "permission:invoice.%2A" }]
      )
      expect(described_class.pattern_chain("a.b.c").map { |t| t["object"] })
        .to eq(["permission:a.b.c", "permission:a.b.%2A", "permission:a.%2A"])
    end
  end

  describe ".ref_cel" do
    it "reads a missing value as null, with any key" do
      expect(described_class.ref_cel("resource.attributes.a-b"))
        .to eq('dyn("a-b" in resource.attributes ? resource.attributes["a-b"] : null)')
      expect(described_class.ref_cel("context.hour")).to eq('dyn("hour" in context ? context["hour"] : null)')
    end
  end

  describe ".reads_resource?" do
    it "is true when a condition reads the resource" do
      expect(described_class.reads_resource?({ "not" => { "eq" => [{ "ref" => "resource.id" }, "x"] } })).to be(true)
      expect(described_class.reads_resource?({ "eq" => [{ "ref" => "context.freeze" }, true] })).to be(false)
    end
  end

  describe ".model" do
    let(:result) do
      described_class.model(
        { "roles" => { "viewer" => { "permissions" => ["invoice.read"] } },
          "rules" => [
            { "name" => "freeze", "effect" => "deny", "permissions" => ["invoice.*"],
              "when" => { "eq" => [{ "ref" => "context.freeze" }, true] } },
            { "name" => "own", "effect" => "allow", "permissions" => ["invoice.read"],
              "when" => { "eq" => [{ "ref" => "resource.attributes.ownerId" }, { "ref" => "principal.id" }] } }
          ] }
      )
    end
    let(:tuples) { result[1] }

    it "has a CEL condition for each rule" do
      expect(result[0]["conditions"].keys).to eq(%w[bd_rule_0 bd_rule_1])
      expect(result[0].dig("conditions", "bd_rule_0", "expression"))
        .to eq('(dyn("freeze" in context ? context["freeze"] : null) == true)')
    end

    it "writes the roles and the rules as tuples" do
      expect(tuples).to include(
        { "user" => "role:viewer#assignee", "relation" => "granted", "object" => "permission:invoice.read" },
        { "user" => "user:*", "relation" => "active", "object" => "rule:0", "condition" => { "name" => "bd_rule_0" } },
        { "user" => "rule:0#active", "relation" => "denied", "object" => "permission:invoice.%2A" }
      )
    end

    it "puts a rule that reads the resource on the relations for the plan" do
      expect(tuples).to include(
        { "user" => "rule:1#active", "relation" => "granted_r", "object" => "permission:invoice.read" },
        { "user" => "rule:1#linked", "relation" => "granted_r_any", "object" => "permission:invoice.read" }
      )
    end
  end
end
