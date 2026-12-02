# frozen_string_literal: true

require "json_schemer"
require "pathname"

module Benchdog
  # Checks flags and expressions against the spec's JSON Schema.
  module Validation
    # A copy of spec/schema/flag.schema.json. A spec checks that the two are the same.
    SCHEMA_PATH = File.join(File.dirname(__FILE__), "flag.schema.json")
    FLAG = JSONSchemer.schema(Pathname.new(SCHEMA_PATH))
    EXPRESSION = FLAG.ref("#/$defs/expression")

    module_function

    # The first error, as the TypeScript admin API words it, or nil for a valid flag.
    def flag_error(flag)
      error = FLAG.validate(flag).first
      return nil unless error

      pointer = error["data_pointer"].to_s
      "The flag is not valid: #{pointer.empty? ? '/' : pointer} #{error['error']}".strip
    end

    def expression?(expression) = EXPRESSION.valid?(expression)
  end
end
