# frozen_string_literal: true

require "benchdog/authz/engines/cerbos"

# Plan nodes in the shape of the Cerbos clients.
module CerbosNodes
  module_function

  def op(operator, *operands) = { "operator" => operator, "operands" => operands }
  def name(text) = { "name" => text }
  def val(value) = { "value" => value }

  def attribute(key)
    op("if", op("has", name("request.resource.attr.#{key}")), name("request.resource.attr.#{key}"), val(nil))
  end

  def typed(node, type) = op("eq", op("type", node), name(type))
end

RSpec.describe Benchdog::Authz::Cerbos do
  let(:policy) do
    { "roles" => { "viewer" => { "permissions" => ["invoice.read"] }, "admin" => { "permissions" => ["*"] } },
      "rules" => [
        { "name" => "big", "effect" => "deny", "permissions" => ["invoice.*"],
          "when" => { "gt" => [{ "ref" => "resource.attributes.amount" }, 10_000] } },
        { "name" => "own", "effect" => "allow", "permissions" => ["invoice.read"],
          "when" => { "eq" => [{ "ref" => "resource.attributes.ownerId" }, { "ref" => "principal.id" }] } }
      ] }
  end

  describe ".action_of" do
    it "writes a permission pattern as a Cerbos action" do
      expect(%w[invoice.read invoice.* *].map { |p| described_class.action_of(p) }).to eq(%w[invoice:read invoice:* *])
    end
  end

  describe ".policies" do
    let(:docs) { described_class.policies(policy, resource_kind: "benchdog") }

    it "is one resource policy for all kinds" do
      expect(docs[0]["apiVersion"]).to eq("api.cerbos.dev/v1")
      expect(docs[0].dig("resourcePolicy", "resource")).to eq("benchdog")
    end

    it "has a rule for each role, the direct permissions and each policy rule" do
      expect(docs[0].dig("resourcePolicy", "rules").map { |r| r.values_at("effect", "roles", "actions") }).to eq(
        [["EFFECT_ALLOW", ["admin"], ["*"]], ["EFFECT_ALLOW", ["viewer"], ["invoice:read"]],
         ["EFFECT_ALLOW", ["*"], ["*"]], ["EFFECT_DENY", ["*"], ["invoice:*"]],
         ["EFFECT_ALLOW", ["*"], ["invoice:read"]]]
      )
    end

    it "has an explain policy with one rule and an output" do
      explain = docs[1]["resourcePolicy"]
      expect(explain["resource"]).to eq("benchdog_explain")
      expect(explain["rules"].size).to eq(1)
      output = explain["rules"][0].dig("output", "when", "ruleActivated")
      expect(output).to include('"deny": [')
      expect(output).to include('? "big" : ""')
    end

    it "rejects a role name that the adapter uses" do
      expect do
        described_class.policies({ "roles" => { "benchdog:principal" => { "permissions" => [] } }, "rules" => [] })
      end
        .to raise_error(/benchdog:principal/)
    end
  end

  describe ".condition_cel" do
    it "reads a missing value as null" do
      expect(described_class.condition_cel({ "eq" => [{ "ref" => "resource.attributes.label" }, nil] }))
        .to eq("((has(R.attr.label) ? R.attr.label : null) == null)")
    end

    it "compares only numbers" do
      expect(described_class.condition_cel({ "lt" => [{ "ref" => "context.hour" }, 17] }))
        .to include("type((has(P.attr.bd_context.hour) ? P.attr.bd_context.hour : null)) == double")
    end

    it "computes a condition of two literals now" do
      expect(described_class.condition_cel({ "eq" => ["10", 10] })).to eq("false")
      expect(described_class.condition_cel({ "lt" => ["a", 1] })).to eq("false")
    end

    it "reads the id and the tenant" do
      expect(described_class.condition_cel({ "ne" => [{ "ref" => "resource.id" }, { "ref" => "principal.tenant" }] }))
        .to eq("((R.attr.bd_has_id == true ? R.id : null) != (has(P.attr.bd_tenant) ? P.attr.bd_tenant : null))")
    end

    it "rejects an attribute name that is not a CEL identifier" do
      expect { described_class.condition_cel({ "eq" => [{ "ref" => "resource.attributes.a-b" }, 1] }) }
        .to raise_error(/a-b/)
    end
  end

  describe "Plan.condition" do
    include CerbosNodes

    def condition(node) = Benchdog::Authz::Cerbos::Plan.condition(node)

    it "reads the \"missing is null\" pattern as a reference" do
      expect(condition(op("eq", attribute("ownerId"), val("u1"))))
        .to eq({ "eq" => [{ "ref" => "resource.attributes.ownerId" }, "u1"] })
    end

    it "drops a number guard next to a comparison" do
      x = attribute("amount")
      guarded = op("and", op("or", op("or", typed(x, "int"), typed(x, "uint")), typed(x, "double")),
                   op("gt", x, val(10_000)))
      expect(condition(op("not",
                          guarded))).to eq({ "not" => { "gt" => [{ "ref" => "resource.attributes.amount" }, 10_000] } })
    end

    it "reads the tenant and the id" do
      id = op("if", op("eq", name("request.resource.attr.bd_has_id"), val(true)), name("request.resource.id"), val(nil))
      expect(condition(op("and", op("eq", attribute("bd_tenant"), val("t1")), op("ne", id, val("x"))))).to eq(
        { "and" => [{ "eq" => [{ "ref" => "resource.tenant" }, "t1"] }, { "ne" => [{ "ref" => "resource.id" }, "x"] }] }
      )
    end

    it "reads `in` with a list guard" do
      tags = attribute("tags")
      expect(condition(op("and", typed(tags, "list"), op("in", val("u1"), tags))))
        .to eq({ "in" => ["u1", { "ref" => "resource.attributes.tags" }] })
    end

    it "raises UnsupportedPlanError for an operator that the plan grammar does not have" do
      expect { condition(op("startsWith", attribute("name"), val("a"))) }.to raise_error(Benchdog::Authz::UnsupportedPlanError)
    end

    it "reads the operands of the HTTP API" do
      api = { "expression" => { "operator" => "eq", "operands" => [{ "variable" => "request.resource.id" },
                                                                   { "value" => "a" }] } }
      expect(Benchdog::Authz::Cerbos::Plan.from_api(api)).to eq(op("eq", name("request.resource.id"), val("a")))
    end
  end
end
