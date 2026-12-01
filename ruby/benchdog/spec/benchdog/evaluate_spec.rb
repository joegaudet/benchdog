# frozen_string_literal: true

RSpec.describe Benchdog, ".evaluate" do
  Vectors.eval_files.each do |name, doc|
    describe name do
      doc.fetch("cases").each do |vector_case|
        it vector_case.fetch("name") do
          expect(Vectors.evaluate(doc, vector_case)).to eq(vector_case.fetch("expect"))
        end
      end
    end
  end
end
