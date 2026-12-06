# frozen_string_literal: true

require "benchdog/authz"

module Benchdog
  module Authz
    # The Casbin engine adapter, with the casbin-ruby gem. The model runs in process (decision
    # 7). The gem is not a dependency of benchdog-authz: add `casbin-ruby` to the Gemfile of the
    # host. The engine loads it when you make an engine.
    class CasbinEngine
      # The default model (SPEC 11.5 in Casbin). The policy rows are in decision order, and the
      # priority effect lets the first matched row decide. `bdSubject` reads the roles and the
      # permissions of the principal at check time. `bdWhen` evaluates the ABAC condition of a
      # rule.
      DEFAULT_MODEL = <<~CONF
        [request_definition]
        r = sub, obj, perm, ctx

        [policy_definition]
        p = priority, sub, perm, eft

        [policy_effect]
        e = priority(p.eft) || deny

        [matchers]
        m = keyMatch(r.perm, p.perm) && bdSubject(r.sub, p.sub, r.perm) && bdWhen(p.sub, r.sub, r.obj, r.ctx)
      CONF

      # The Casbin policy rows for a Benchdog policy: deny rules, then roles, then one row for
      # the direct permissions, then allow rules. Each group is in sorted order (SPEC 11.5).
      def self.policy_rows(policy)
        rules = lambda do |effect|
          policy["rules"].select { |r| r["effect"] == effect }.sort_by { |r| r["name"] }
                         .flat_map { |r| r["permissions"].map { |p| ["rule:#{r['name']}", p, effect] } }
        end
        roles = policy["roles"].keys.sort.flat_map do |role|
          policy["roles"][role]["permissions"].map { |p| ["role:#{role}", p, "allow"] }
        end
        rows = rules.call("deny") + roles + [%w[permission * allow]] + rules.call("allow")
        rows.each_with_index.map { |row, i| [format("%06d", i), *row] }
      end

      # With `model`, a Casbin model to use in place of the default. It must keep the request
      # shape.
      def initialize(policy, model: DEFAULT_MODEL)
        CasbinEngine.load_gem
        @conditions = policy["rules"].to_h { |r| ["rule:#{r['name']}", r["when"]] }
        @enforcer = ::Casbin::Enforcer.new(::Casbin::CoreEnforcer.new_model("", model))
        # casbin-ruby writes each decision to its logger (a deny at the error level). The engine
        # does not log decisions: the facade has the decision hook.
        @enforcer.define_singleton_method(:log_request) { |*_request| nil }
        @enforcer.add_function("bdSubject", ->(sub, psub, perm) { subject?(sub, psub, perm) })
        @enforcer.add_function("bdWhen", ->(psub, sub, obj, ctx) { when?(psub, sub, obj, ctx) })
        @enforcer.add_policies(CasbinEngine.policy_rows(policy))
      end

      # Loads casbin-ruby. Version 1.1.1 reads the model text with StringIO, but does not load it.
      def self.load_gem
        require "stringio"
        require "casbin-ruby"
      rescue LoadError => e
        raise LoadError, "Benchdog Authz: the Casbin engine needs the casbin-ruby gem (#{e.message})."
      end

      def check(principal, action, resource, context = {})
        permission = "#{resource['kind']}.#{action}"
        # The explain value is the one policy row that decided, or an empty list.
        _, row = @enforcer.enforce_ex(principal, resource, permission, context)
        return Authz.decision_for(nil) if row.empty?

        sub = row.fetch(1)
        eft = row.fetch(3)
        step, name = if sub == "permission" then ["permission", direct_permission(principal, permission)]
                     elsif sub.start_with?("role:") then ["role", sub.delete_prefix("role:")]
                     else [eft, sub.delete_prefix("rule:")]
                     end
        Authz.decision_for({ "step" => step, "name" => name, "allow" => eft == "allow", "when" => true })
      end

      def check_many(principal, checks, context = {})
        checks.map { |c| check(principal, c["action"], c["resource"], context) }
      end

      # The plan comes from the filtered policy: the rows that match the permission and the
      # subject, in priority order, with their conditions (SPEC 11.7).
      def plan(principal, action, kind, context = {})
        permission = "#{kind}.#{action}"
        rows = @enforcer.get_policy.filter_map do |row|
          next unless Authz.pattern_matches?(row.fetch(2), permission)

          plan_row(principal, permission, row.fetch(1), row.fetch(3))
        end
        Authz.plan_from_rows(rows, principal, context)
      end

      private

      def plan_row(principal, permission, sub, eft)
        if sub == "permission"
          name = direct_permission(principal, permission)
          return name && { "step" => "permission", "name" => name, "allow" => true, "when" => true }
        end
        role = sub.start_with?("role:")
        return nil if role && !principal["roles"].include?(sub.delete_prefix("role:"))

        { "step" => role ? "role" : eft, "name" => sub.split(":", 2).last, "allow" => eft == "allow",
          "when" => @conditions.fetch(sub, true) }
      end

      def direct_permission(principal, permission)
        (principal["permissions"] || []).select { |x| Authz.pattern_matches?(x, permission) }.min
      end

      def subject?(sub, psub, perm)
        return sub["roles"].include?(psub.delete_prefix("role:")) if psub.start_with?("role:")
        return (sub["permissions"] || []).any? { |p| Authz.pattern_matches?(p, perm) } if psub == "permission"

        true
      end

      def when?(psub, sub, obj, ctx)
        condition = @conditions.fetch(psub, nil)
        condition.nil? || Condition.evaluate(condition, { "principal" => sub, "resource" => obj, "context" => ctx })
      end
    end
  end
end
