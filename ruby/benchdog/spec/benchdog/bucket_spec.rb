# frozen_string_literal: true

RSpec.describe Benchdog, ".bucket" do
  Vectors.read("vectors/bucket.json").fetch("cases").each do |c|
    it "gives #{c.fetch('bucket')} for #{c.fetch('text').inspect}" do
      expect(described_class.bucket(c.fetch("text"))).to eq(c.fetch("bucket"))
    end
  end
end
