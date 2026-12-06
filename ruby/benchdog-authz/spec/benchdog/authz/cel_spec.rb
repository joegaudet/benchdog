# frozen_string_literal: true

RSpec.describe Benchdog::Authz::Cel do
  def cel(condition) = described_class.condition(condition) { |path| "$#{path}" }

  it "writes and, or and not" do
    expect(cel({ "and" => [true, { "or" => [false, { "not" => true }] }] })).to eq("(true && (false || !true))")
  end

  it "writes eq, ne and in" do
    expect(cel({ "eq" => [{ "ref" => "a.b" }, "x"] })).to eq('($a.b == "x")')
    expect(cel({ "ne" => [{ "ref" => "a.b" }, nil] })).to eq("($a.b != null)")
    expect(cel({ "in" => [{ "ref" => "a.b" }, ["x", 1]] })).to eq('($a.b in ["x", 1])')
    expect(cel({ "in" => ["x", { "ref" => "a.b" }] })).to eq('(type($a.b) == list && "x" in $a.b)')
  end

  it "puts a number guard on each reference of a comparison" do
    expect(cel({ "lte" => [{ "ref" => "a" }, { "ref" => "b" }] })).to eq(
      "((type($a) == int || type($a) == uint || type($a) == double) && " \
      "(type($b) == int || type($b) == uint || type($b) == double) && $a <= $b)"
    )
  end

  it "computes a condition that the references do not change" do
    expect(cel({ "gt" => [2, 1] })).to eq("true")
    expect(cel({ "gte" => [{ "ref" => "context.a" }, "1"] })).to eq("false")
    expect(cel({ "in" => [{ "ref" => "context.a" }, "abc"] })).to eq("false")
  end
end
