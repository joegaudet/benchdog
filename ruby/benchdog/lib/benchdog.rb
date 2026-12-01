# frozen_string_literal: true

require_relative "benchdog/version"
require_relative "benchdog/bucket"
require_relative "benchdog/values"
require_relative "benchdog/expression"
require_relative "benchdog/schedule"
require_relative "benchdog/evaluator"
require_relative "benchdog/audit"

# Feature flags for Ruby. See https://joegaudet.com/benchdog/.
module Benchdog
  # The version of spec/VERSION that this gem follows. The TypeScript and Python cores have the
  # same constant, and each test suite checks it against that file.
  SPEC_VERSION = "1"
end
