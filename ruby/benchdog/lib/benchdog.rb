# frozen_string_literal: true

require_relative "benchdog/version"

# Feature flags for Ruby. See https://joegaudet.com/benchdog/.
module Benchdog
  # The version of spec/SPEC.md that this gem follows. The TypeScript and Python cores have the
  # same constant, and each test suite checks it against the spec file.
  SPEC_VERSION = "0"
end
