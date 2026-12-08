# frozen_string_literal: true

require_relative "benchdog/version"
require_relative "benchdog/bucket"
require_relative "benchdog/values"
require_relative "benchdog/expression"
require_relative "benchdog/schedule"
require_relative "benchdog/evaluator"
require_relative "benchdog/audit"
require_relative "benchdog/store"
require_relative "benchdog/client"
require_relative "benchdog/validation"
require_relative "benchdog/payload"
require_relative "benchdog/observe"
require_relative "benchdog/observe_redact"
require_relative "benchdog/observe_code"
require_relative "benchdog/observe_record"
require_relative "benchdog/observe_tracker"
require_relative "benchdog/usage"
require_relative "benchdog/approvals"
require_relative "benchdog/admin_api"

# Feature flags for Ruby. See https://ember-workbench.dev/benchdog/.
module Benchdog
  # The version of spec/VERSION that this gem follows. The TypeScript and Python cores have the
  # same constant, and each test suite checks it against that file.
  SPEC_VERSION = "1"
end
