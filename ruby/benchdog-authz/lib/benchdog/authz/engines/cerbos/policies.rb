# frozen_string_literal: true

require "json"

module Benchdog
  module Authz
    # The Cerbos engine parts: the two resource policies, the CEL of a condition and the
    # translation of a query plan. It is a port of @benchdog-ts/authz-cerbos.
    module Cerbos
      IDENT = /\A[A-Za-z_][A-Za-z0-9_]*\z/
      # The attribute names that the adapter adds. A host attribute must not use them. On the
      # resource: `bd_tenant` and `bd_has_id`. On the principal: `bd_tenant`, `bd_permissions`,
      # `bd_permission` (the permission of the check) and `bd_context` (the context of the check).
      RESERVED = %w[bd_tenant bd_has_id bd_permissions bd_permission bd_context].freeze
      # The role that the adapter gives each principal, so that `roles: ["*"]` rules match.
      ANY_ROLE = "benchdog:principal"
      # The action of the explain policy.
      EXPLAIN_ACTION = "explain"
      API_VERSION = "api.cerbos.dev/v1"

      module_function

      def or_null(parent, key)
        raise ArgumentError, "Cerbos: the attribute name \"#{key}\" must be a CEL identifier." unless IDENT.match?(key)

        "(has(#{parent}.#{key}) ? #{parent}.#{key} : null)"
      end

      # A reference of SPEC 11.3 as CEL. A missing value is null (SPEC 11.3).
      def ref_cel(path)
        root, *rest = path.split(".", -1)
        cel = case root
              when "context" then rest.size == 1 ? or_null("P.attr.bd_context", rest.fetch(0)) : nil
              when "principal", "resource" then subject_ref(root.to_s, rest)
              end
        cel || raise(ArgumentError, "Authz: \"#{path}\" is not a reference of SPEC 11.3.")
      end

      # A reference to the principal or the resource, or nil.
      def subject_ref(root, rest)
        attr = root == "principal" ? "P.attr" : "R.attr"
        return root == "principal" ? "P.id" : "(R.attr.bd_has_id == true ? R.id : null)" if rest == ["id"]
        return or_null(attr, "bd_tenant") if rest == ["tenant"]

        rest.size == 2 && rest[0] == "attributes" ? or_null(attr, rest[1]) : nil
      end

      # A condition of SPEC 11.3 as a CEL expression for Cerbos.
      def condition_cel(condition)
        Cel.condition(condition) { |path| ref_cel(path) }
      end

      # A permission pattern (`invoice.read`, `invoice.*`, `*`) as a Cerbos action.
      def action_of(pattern)
        pattern.sub(".", ":")
      end

      def cel(value)
        JSON.generate(value)
      end

      # True when the pattern `p` matches the permission of the check (SPEC 11.1).
      def matches(pat)
        "(#{pat} == \"*\" || #{pat} == P.attr.bd_permission || (#{pat}.endsWith(\".*\") && " \
          "P.attr.bd_permission.startsWith(#{pat}.substring(0, size(#{pat}) - 1))))"
      end

      def any_matches(patterns)
        "#{cel(patterns)}.exists(p, #{matches('p')})"
      end

      # The default model (SPEC 11.5) as two Cerbos resource policies:
      #
      # - The decision policy (resource `<kind>`). A Benchdog permission `<kind>.<action>` is the
      #   Cerbos action `<kind>:<action>`. Deny rules win, as in Cerbos.
      # - The explain policy (resource `<kind>_explain`, action `explain`). Its one rule has an
      #   output with the names of all the rules, roles and permissions that match. Cerbos stops
      #   at the first rule that decides, so the outputs of the decision policy cannot give the
      #   first name in sorted order.
      def policies(policy, resource_kind: "benchdog", version: "default")
        if policy["roles"].key?(ANY_ROLE)
          raise ArgumentError,
                "Cerbos: the role name \"#{ANY_ROLE}\" is for the adapter."
        end

        [document(version, resource_kind, decision_rules(policy)),
         document(version, "#{resource_kind}_explain",
                  [{ "name" => "bd_explain", "actions" => [EXPLAIN_ACTION], "effect" => "EFFECT_ALLOW",
                     "roles" => ["*"], "output" => { "when" => { "ruleActivated" => explain(policy) } } }])]
      end

      def document(version, resource, rules)
        { "apiVersion" => API_VERSION,
          "resourcePolicy" => { "version" => version, "resource" => resource, "rules" => rules } }
      end

      def decision_rules(policy)
        roles = policy["roles"].keys.sort.each_with_index.map do |role, i|
          { "name" => "bd_role_#{i}", "actions" => policy["roles"][role]["permissions"].map { |p| action_of(p) },
            "effect" => "EFFECT_ALLOW", "roles" => [role] }
        end
        permissions = { "name" => "bd_permissions", "actions" => ["*"], "effect" => "EFFECT_ALLOW", "roles" => ["*"],
                        "condition" => { "match" => { "expr" => "P.attr.bd_permissions.exists(p, #{matches('p')})" } } }
        rules = policy["rules"].each_with_index.map do |rule, i|
          { "name" => "bd_rule_#{i}", "actions" => rule["permissions"].map { |p| action_of(p) },
            "effect" => rule["effect"] == "deny" ? "EFFECT_DENY" : "EFFECT_ALLOW", "roles" => ["*"],
            "condition" => { "match" => { "expr" => condition_cel(rule["when"]) } } }
        end
        [*roles, permissions, *rules]
      end

      def named(policy, effect)
        items = policy["rules"].select { |r| r["effect"] == effect }.map do |r|
          "(#{any_matches(r['permissions'])} && #{condition_cel(r['when'])}) ? #{cel(r['name'])} : \"\""
        end
        "[#{items.join(', ')}].filter(n, n != \"\")"
      end

      def explain(policy)
        roles = cel(policy["roles"].transform_values { |r| r["permissions"] })
        "{\"deny\": #{named(policy, 'deny')}, " \
          "\"role\": P.roles.filter(r, r in #{roles} && #{roles}[r].exists(p, #{matches('p')})), " \
          "\"permission\": P.attr.bd_permissions.filter(p, #{matches('p')}), " \
          "\"allow\": #{named(policy, 'allow')}}"
      end
    end
  end
end
