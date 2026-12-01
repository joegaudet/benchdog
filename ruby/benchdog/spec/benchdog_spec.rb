# frozen_string_literal: true

RSpec.describe Benchdog do
  it "has the SPEC_VERSION of spec/VERSION" do
    version = File.read(File.expand_path("../../../spec/VERSION", __dir__)).strip
    expect(Benchdog::SPEC_VERSION).to eq(version)
  end
end
