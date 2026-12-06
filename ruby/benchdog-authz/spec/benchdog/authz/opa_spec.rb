# frozen_string_literal: true

require "benchdog/authz/engines/opa"

# Terms in the shape of the OPA Compile API (`/v1/compile`).
module OpaTerms
  module_function

  def v(value) = { "type" => "var", "value" => value }
  def s(value) = { "type" => "string", "value" => value }
  def n(value) = { "type" => "number", "value" => value }

  def ref(*parts)
    { "type" => "ref", "value" => [v(parts[0]), *parts.drop(1).map { |p| s(p) }] }
  end

  def op(name)
    first, *rest = name.split(".")
    { "type" => "ref", "value" => [v(first), *rest.map { |p| s(p) }] }
  end

  def get(key, root = "attributes")
    obj = root == "attributes" ? ref("input", "resource", "attributes") : ref("input", "resource")
    { "type" => "call", "value" => [op("object.get"), obj, s(key), { "type" => "null", "value" => {} }] }
  end

  def query(*exprs)
    { "result" => { "queries" => [exprs.each_with_index.map { |terms, i| { "index" => i, "terms" => terms } }] } }
  end
end

RSpec.describe Benchdog::Authz::Opa do
  describe ".rego_module" do
    let(:text) do
      described_class.rego_module(
        { "roles" => { "viewer" => { "permissions" => ["invoice.read"] } },
          "rules" => [{ "name" => "big", "effect" => "deny", "permissions" => ["invoice.approve"],
                        "when" => { "gt" => [{ "ref" => "resource.attributes.amount" }, 10_000] } }] },
        "benchdog.authz"
      )
    end

    it "declares the package and the Rego v1 syntax" do
      expect(text).to match(/^package benchdog\.authz$/)
      expect(text).to include("import rego.v1")
    end

    it "reads a missing value as null (SPEC 11.3)" do
      expect(text).to include('object.get(input.resource.attributes, "amount", null)')
    end

    it "compares only numbers" do
      expect(text).to include("bd_gt(a, b) if {\n\tis_number(a)")
    end

    it "writes the rules and the conditions" do
      expect(text).to include('bd_deny_names contains "big" if { some p in ["invoice.approve"]; ' \
                              "bd_matches(p, bd_permission) }")
      expect(text).to include('bd_when contains "big" if bd_c0')
      expect(text).to include('bd_c0 if bd_gt(object.get(input.resource.attributes, "amount", null), 10000)')
      expect(text).to include('bd_roles := {"viewer":["invoice.read"]}')
    end

    it "rejects a reference that SPEC 11.3 does not define" do
      policy = { "roles" => {}, "rules" => [{ "name" => "x", "effect" => "allow", "permissions" => ["*"],
                                              "when" => { "eq" => [{ "ref" => "resource.kind" }, "a"] } }] }
      expect { described_class.rego_module(policy, "benchdog.authz") }.to raise_error(/resource\.kind/)
    end
  end

  describe "Conditions" do
    it "writes and, or and not as rules, with the root first" do
      conditions = described_class::Conditions.new
      root = conditions.add({ "or" => [{ "and" => [true, false] }, { "not" => true }] })
      expect(root).to eq("bd_c0")
      expect(conditions.lines).to eq(["bd_c2 if true", "bd_c3 if false", "bd_c1 if { bd_c2; bd_c3 }",
                                      "bd_c0 if bd_c1", "bd_c5 if true", "bd_c4 if not bd_c5", "bd_c0 if bd_c4"])
    end
  end

  describe "Compile.condition" do
    include OpaTerms

    def condition(compiled) = Benchdog::Authz::Opa::Compile.condition(compiled)

    it "reads no query as false and an empty query as true" do
      expect(condition({ "result" => {} })).to be(false)
      expect(condition({ "result" => { "queries" => [[]] } })).to be(true)
    end

    it "reads object.get with a value as an equality" do
      expect(condition(query([*get("ownerId")["value"], s("u1")])))
        .to eq({ "eq" => [{ "ref" => "resource.attributes.ownerId" }, "u1"] })
    end

    it "drops the is_number guard of a comparison" do
      expect(condition(query([op("is_number"), get("amount")], [op("gt"), get("amount"), n(10_000)])))
        .to eq({ "gt" => [{ "ref" => "resource.attributes.amount" }, 10_000] })
    end

    it "keeps a number test when no comparison is next to the guard" do
      expect(condition(query([op("is_number"), get("amount")])))
        .to eq({ "or" => [{ "lt" => [{ "ref" => "resource.attributes.amount" }, 0] },
                          { "gte" => [{ "ref" => "resource.attributes.amount" }, 0] }] })
    end

    it "reads two queries as or, and a negated support rule as not" do
      compiled = { "result" => {
        "queries" => [[{ "index" => 0, "terms" => [op("eq"), get("tenant", "resource"), s("t1")] }],
                      [{ "index" => 0, "negated" => true, "terms" => ref("data", "partial", "__not1__") }]],
        "support" => [{ "package" => { "path" => [v("data"), s("partial")] },
                        "rules" => [{ "head" => { "name" => "__not1__" },
                                      "body" => [{ "index" => 0,
                                                   "terms" => [op("neq"), get("visibility"), s("public")] }] }] }]
      } }
      expect(condition(compiled)).to eq(
        { "or" => [{ "eq" => [{ "ref" => "resource.tenant" }, "t1"] },
                   { "not" => { "ne" => [{ "ref" => "resource.attributes.visibility" }, "public"] } }] }
      )
    end

    it "follows a variable that object.get binds" do
      compiled = query([*get("team")["value"], v("__local0__")],
                       [op("internal.member_2"), v("__local0__"), { "type" => "array", "value" => [s("a"), s("b")] }])
      expect(condition(compiled)).to eq({ "in" => [{ "ref" => "resource.attributes.team" }, %w[a b]] })
    end

    it "raises UnsupportedPlanError for a built-in that the plan grammar does not have" do
      expect { condition(query([op("startswith"), get("name"), s("a")])) }
        .to raise_error(Benchdog::Authz::UnsupportedPlanError)
    end

    it "raises UnsupportedPlanError for a list type test with no `in`" do
      expect { condition(query([op("is_array"), get("tags")])) }.to raise_error(Benchdog::Authz::UnsupportedPlanError)
    end

    it "raises UnsupportedPlanError for a reference out of the resource" do
      expect { condition(query([op("eq"), ref("input", "resource", "kind"), s("a")])) }
        .to raise_error(Benchdog::Authz::UnsupportedPlanError, /input\.resource\.kind/)
    end
  end
end
