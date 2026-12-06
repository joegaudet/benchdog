# frozen_string_literal: true

# A builder that runs the filter in memory with SQL rules: a comparison with NULL is unknown
# (nil), and a row matches only when the filter is true.
class SqlRules
  OPERATORS = {
    "eq" => ->(x, v) { x == v }, "ne" => ->(x, v) { x != v },
    "in" => ->(x, v) { v.include?(x) }, "not_in" => ->(x, v) { !v.include?(x) },
    "lt" => ->(x, v) { x < v }, "lte" => ->(x, v) { x <= v },
    "gt" => ->(x, v) { x > v }, "gte" => ->(x, v) { x >= v }
  }.freeze

  def always = ->(_row) { true }
  def never = ->(_row) { false }

  def and(parts)
    lambda do |row|
      v = parts.map { |p| p.call(row) }
      v.include?(false) ? false : (true unless v.include?(nil))
    end
  end

  def or(parts)
    lambda do |row|
      v = parts.map { |p| p.call(row) }
      v.include?(true) || (false unless v.include?(nil))
    end
  end

  def compare(field, operator, value)
    lambda do |row|
      x = row[field]
      next x.nil? if operator == "null"
      next !x.nil? if operator == "not_null"

      OPERATORS.fetch(operator).call(x, value) unless x.nil?
    end
  end
end

FILTER_FIELDS = {
  "resource.id" => "id", "resource.tenant" => "tenant", "resource.attributes.ownerId" => "ownerId",
  "resource.attributes.amount" => "amount", "resource.attributes.team" => "team",
  "resource.attributes.archived" => "archived", "resource.attributes.visibility" => "visibility"
}.freeze

FILTER_ROWS = [
  { "id" => "a", "tenant" => "t1", "attributes" => { "ownerId" => "u1", "team" => "blue", "amount" => 5 } },
  { "id" => "b", "tenant" => "t2", "attributes" => { "ownerId" => "u2", "team" => "red", "amount" => 50 } },
  { "id" => "c", "attributes" => { "amount" => 500 } }
].freeze

NULL_CASES = [
  { "ne" => [{ "ref" => "resource.attributes.ownerId" }, "u1"] },
  { "not" => { "in" => [{ "ref" => "resource.attributes.team" }, ["red", nil]] } },
  { "not" => { "gt" => [{ "ref" => "resource.attributes.amount" }, 10] } },
  { "lt" => [10, { "ref" => "resource.attributes.amount" }] },
  { "eq" => [{ "ref" => "resource.tenant" }, nil] }
].freeze

RSpec.describe Benchdog::Authz::Filter do
  let(:policy) { AuthzVectors.read("plan").fetch("policy") }

  def matches(plan, resources)
    filter = described_class.build(plan, FILTER_FIELDS, SqlRules.new)
    rows = resources.select do |r|
      filter.call({ "id" => r["id"], "tenant" => r["tenant"], **r["attributes"] }) == true
    end
    rows.map { |r| r["id"] }
  end

  AuthzVectors.read("plan").fetch("cases").each do |c|
    it "filters as the plan: #{c.fetch('name')}" do
      plan = Benchdog::Authz.plan(policy, c["principal"], c["action"], c["kind"], c["context"])
      expect(matches(plan, c["resources"])).to eq(c.dig("expect", "matches"))
    end
  end

  NULL_CASES.each do |condition|
    it "keeps the null rules: #{condition}" do
      plan = { "condition" => condition }
      expected = FILTER_ROWS.select { |r| Benchdog::Authz.evaluate_plan(plan, r) }.map { |r| r["id"] }
      expect(matches(plan, FILTER_ROWS)).to eq(expected)
    end
  end

  it "refuses a comparison of two columns" do
    plan = { "condition" => { "eq" => [{ "ref" => "resource.id" }, { "ref" => "resource.tenant" }] } }
    expect { matches(plan, []) }.to raise_error(Benchdog::Authz::UnsupportedPlanError)
  end
end
