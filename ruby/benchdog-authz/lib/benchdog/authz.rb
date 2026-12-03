# frozen_string_literal: true

require "benchdog"
require_relative "authz/condition"
require_relative "authz/cel"
require_relative "authz/decide"
require_relative "authz/merge"
require_relative "authz/claims"
require_relative "authz/engine"
require_relative "authz/facade"
require_relative "authz/store"
require_relative "authz/filter"

module Benchdog
  # RBAC and ABAC for the host app (SPEC section 11). It is a sibling of the flags (ADR 0101).
  module Authz
    # The version of spec/AUTHZ_VERSION that this gem follows. The TypeScript and Python cores
    # have the same constant.
    AUTHZ_SPEC_VERSION = "1"

    # Raised when an engine cannot express a plan in the plan grammar (SPEC 11.7).
    class UnsupportedPlanError < StandardError; end
  end
end
