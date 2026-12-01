# frozen_string_literal: true

RSpec.describe Benchdog do
  it "has the SPEC_VERSION of spec/SPEC.md" do
    spec_file = File.expand_path("../../../spec/SPEC.md", __dir__)
    version = File.read(spec_file)[/^Spec version: (\S+)$/, 1]
    expect(Benchdog::SPEC_VERSION).to eq(version)
  end
end
