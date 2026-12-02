# frozen_string_literal: true

RSpec.describe Benchdog::Validation do
  it "keeps a copy of the spec's flag schema that is the same as spec/schema" do
    expect(File.read(described_class::SCHEMA_PATH)).to eq(File.read(File.join(Vectors::DIR, "schema/flag.schema.json")))
  end

  it "checks a flag and an expression" do
    expect(described_class.flag_error({ "key" => "a", "gates" => { "boolean" => true } })).to be_nil
    expect(described_class.flag_error({ "key" => "a",
                                        "gates" => { "expression" => { "Eval" => [1] } } })).to be_a(String)
    expect([described_class.expression?({ "Segment" => "pro" }),
            described_class.expression?({ "All" => [] })]).to eq([true, false])
  end
end
