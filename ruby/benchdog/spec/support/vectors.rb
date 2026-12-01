# frozen_string_literal: true

require "json"

# Reads the shared vectors in spec/vectors at the repo root.
module Vectors
  DIR = File.expand_path("../../../../spec", __dir__)

  module_function

  def read(path)
    JSON.parse(File.read(File.join(DIR, path)))
  end

  def eval_files
    Dir[File.join(DIR, "vectors/eval/*.json")].map { |path| [File.basename(path), JSON.parse(File.read(path))] }
  end

  # Evaluates one case of an eval vector file, with the file's groups.
  def evaluate(doc, vector_case)
    groups = doc.fetch("groups", {}).transform_values { |ids| ->(actor) { ids.include?(actor["id"]) } }
    Benchdog.evaluate(
      doc.fetch("flagSet"), vector_case.fetch("flag"), vector_case.fetch("context"), vector_case.fetch("default"),
      expected_type: vector_case["type"], groups: groups
    ).to_h
  end
end
