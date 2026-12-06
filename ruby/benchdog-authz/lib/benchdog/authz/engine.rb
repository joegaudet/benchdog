# frozen_string_literal: true

module Benchdog
  module Authz
    # The reference engine: SPEC 11.5 and 11.7 in process, with no engine library. An engine
    # has `check`, `check_many` and `plan` (ADR 0102). The principal has its effective roles.
    class MemoryEngine
      def initialize(policy, explain: false)
        @policy = policy
        @explain = explain
      end

      def check(principal, action, resource, context = {})
        Authz.decide(@policy, principal, action, resource, context, explain: @explain)
      end

      def check_many(principal, checks, context = {})
        checks.map { |c| check(principal, c["action"], c["resource"], context) }
      end

      def plan(principal, action, kind, context = {})
        Authz.plan(@policy, principal, action, kind, context)
      end
    end
  end
end
