# frozen_string_literal: true

module Benchdog
  # The decision order (SPEC 11.5) and plans (SPEC 11.7).
  module Authz
    module_function

    # True when a permission pattern matches a permission (SPEC 11.1).
    def pattern_matches?(pattern, permission)
      return true if pattern == "*" || pattern == permission

      pattern.end_with?(".*") && permission.start_with?(pattern.delete_suffix("*"))
    end

    def any_matches?(patterns, permission)
      patterns.any? { |p| pattern_matches?(p, permission) }
    end

    # The rows that can match the permission, in the order of SPEC 11.5: deny rules, roles,
    # direct permissions, allow rules. Each group is in sorted order (code points).
    def decision_rows(policy, principal, permission)
      rule_rows(policy, "deny", permission) + role_rows(policy, principal, permission) +
        permission_rows(principal, permission) + rule_rows(policy, "allow", permission)
    end

    def rule_rows(policy, effect, permission)
      policy["rules"].select { |r| r["effect"] == effect && any_matches?(r["permissions"], permission) }
                     .sort_by { |r| r["name"] }
                     .map do |r|
        { "step" => effect, "name" => r["name"], "allow" => effect == "allow",
          "when" => r["when"] }
      end
    end

    def role_rows(policy, principal, permission)
      roles = principal.fetch("roles", []).uniq.select do |r|
        policy["roles"].key?(r) && any_matches?(policy["roles"][r]["permissions"], permission)
      end
      roles.sort.map { |name| { "step" => "role", "name" => name, "allow" => true, "when" => true } }
    end

    def permission_rows(principal, permission)
      principal.fetch("permissions", []).uniq.select { |p| pattern_matches?(p, permission) }.sort
               .map { |name| { "step" => "permission", "name" => name, "allow" => true, "when" => true } }
    end

    # Turns the row that matched into a decision.
    def decision_for(row)
      return { "allow" => false, "reason" => "NO_MATCH" } unless row

      kind = %w[deny allow].include?(row["step"]) ? "rule" : row["step"]
      { "allow" => row["allow"], "reason" => row["allow"] ? "ALLOW" : "DENY", "policy" => "#{kind}:#{row['name']}" }
    end

    # The reference decision of SPEC 11.5. With explain, the decision has a trace (SPEC 11.6).
    def decide(policy, principal, action, resource, context = {}, explain: false)
      scope = { "principal" => principal, "resource" => resource, "context" => context }
      trace = [] # : Array[json_hash]
      decided = nil
      decision_rows(policy, principal, "#{resource['kind']}.#{action}").each do |row|
        matched = Condition.evaluate(row["when"], scope)
        trace << { "step" => row["step"], "name" => row["name"], "matched" => matched } if explain
        next unless matched && !decided

        decided = row
        break unless explain
      end
      decision = decision_for(decided)
      explain ? decision.merge("trace" => trace) : decision
    end

    # The plan for rows in decision order: a resource is allowed when the first row whose
    # condition is true allows.
    def plan_from_rows(rows, principal, context = {})
      known = { "principal" => principal, "context" => context }
      allowed = [] # : Array[untyped]
      earlier = [] # : Array[untyped]
      rows.each do |row|
        cond = Condition.partial(row["when"], known)
        allowed << Condition.combine("and", earlier.map { |c| Condition.negate(c) } + [cond]) if row["allow"]
        earlier << cond
        break if cond.equal?(true)
      end
      to_plan(Condition.combine("or", allowed))
    end

    def to_plan(condition)
      return "always" if condition.equal?(true)
      return "never" if condition.equal?(false)

      { "condition" => condition }
    end

    # The reference plan of SPEC 11.7.
    def plan(policy, principal, action, kind, context = {})
      plan_from_rows(decision_rows(policy, principal, "#{kind}.#{action}"), principal, context)
    end

    # True when a plan allows a resource.
    def evaluate_plan(plan, resource)
      return true if plan == "always"
      return false if plan == "never"

      Condition.evaluate(plan["condition"], { "resource" => resource })
    end
  end
end
