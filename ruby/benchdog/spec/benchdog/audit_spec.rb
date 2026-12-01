# frozen_string_literal: true

RSpec.describe Benchdog::Audit do
  doc = Vectors.read("vectors/audit.json")

  doc.fetch("entries").each do |e|
    it "makes the canonical JSON of #{e.fetch('name')}" do
      expect(described_class.canonical_json(e.fetch("entry"))).to eq(e.fetch("canonical"))
    end

    it "makes the hash of #{e.fetch('name')}" do
      expect(described_class.hash_entry(e.fetch("entry"))).to eq(e.fetch("hash"))
    end
  end

  doc.fetch("chains").each do |c|
    it "verifies the chain: #{c.fetch('name')}" do
      expect(described_class.verify_chain(c.fetch("entries"))).to eq(c.fetch("expect"))
    end
  end
end
