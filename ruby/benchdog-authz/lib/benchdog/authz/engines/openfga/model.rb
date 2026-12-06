# frozen_string_literal: true

require "json"

module Benchdog
  module Authz
    # The OpenFGA engine parts: the default model and the policy as tuples. It is a port of
    # @benchdog-ts/authz-openfga.
    module OpenFga
      MAP_ANY = { "type_name" => "TYPE_NAME_MAP", "generic_types" => [{ "type_name" => "TYPE_NAME_ANY" }] }.freeze
      RELATIONS = %w[parent granted denied granted_r denied_r granted_r_any denied_r_any].freeze
      ACTIVE = [{ "type" => "rule", "relation" => "active" }].freeze

      module_function

      # An empty JSON object.
      def empty
        {}
      end

      # The userset of the tuples that are written on the relation.
      def direct
        { "this" => empty }
      end

      # An OpenFGA object id. `*`, `#`, `:`, `%` and spaces are not safe in an id.
      def object_id_of(id)
        id.gsub(/[%*#: ]/) { |c| format("%%%02X", c.ord) }
      end

      # A reference of SPEC 11.3 as CEL on the request context. A missing value is null.
      def ref_cel(path)
        root, *rest = path.split(".", -1)
        case root
        when "context" then return dyn_get("context", rest.fetch(0)) if rest.size == 1
        when "principal", "resource"
          return dyn_get(root.to_s, rest.fetch(0)) if [["id"], ["tenant"]].include?(rest)
          return dyn_get("#{root}.attributes", rest.fetch(1)) if rest.size == 2 && rest[0] == "attributes"
        end
        raise ArgumentError, "Authz: \"#{path}\" is not a reference of SPEC 11.3."
      end

      def dyn_get(parent, key)
        "dyn(#{JSON.generate(key)} in #{parent} ? #{parent}[#{JSON.generate(key)}] : null)"
      end

      # True when a condition reads the resource.
      def reads_resource?(value)
        case value
        when Array then value.any? { |x| reads_resource?(x) }
        when Hash
          return value["ref"].start_with?("resource.") if value["ref"].is_a?(String)

          value.values.any? { |x| reads_resource?(x) }
        else false
        end
      end

      # The chain from a permission to the patterns that match it (SPEC 11.1), as `parent` tuples.
      def pattern_chain(permission)
        parts = permission.split(".")
        patterns = [permission]
        (parts.size - 1).downto(1) { |n| patterns << "#{parts.take(n).join('.')}.*" }
        patterns << "*"
        (1...patterns.size).map do |i|
          { "user" => "permission:#{object_id_of(patterns.fetch(i))}", "relation" => "parent",
            "object" => "permission:#{object_id_of(patterns.fetch(i - 1))}" }
        end
      end

      # The default model (SPEC 11.5) for OpenFGA, and the policy as tuples. Gives
      # `[model, tuples]`.
      #
      # - `role:<name>#assignee` has the permission patterns of the role (`granted`).
      # - Each rule is an object `rule:<n>`. `user:*` is `active` on it with a CEL condition. The
      #   rule is `granted` or `denied` on its permission patterns.
      # - A permission pattern is a `permission` object. A check gives the chain from the
      #   permission to its patterns (`parent`) as contextual tuples, so `granted from parent`
      #   matches the patterns (SPEC 11.1).
      # - Rules that read the resource use the relations `granted_r` and `denied_r`. A plan cannot
      #   give the resource attributes to OpenFGA, so the plan uses the rules that do not read
      #   the resource, and `linked_r` (with no condition) to find the others.
      def model(policy)
        conditions = {} #: Hash[String, json_hash]
        # `user:*` with no condition keeps an entry point when the policy has no rules.
        active = [{ "type" => "user", "wildcard" => empty }] #: Array[json_hash]
        tuples = role_tuples(policy)
        policy["rules"].each_with_index do |rule, i|
          name = "bd_rule_#{i}"
          conditions[name] = { "name" => name, "expression" => Cel.condition(rule["when"]) { |p| ref_cel(p) },
                               "parameters" => { "principal" => MAP_ANY, "resource" => MAP_ANY, "context" => MAP_ANY } }
          active << { "type" => "user", "wildcard" => empty, "condition" => name }
          tuples.concat(rule_tuples(rule, i, name))
        end
        [{ "schema_version" => "1.1", "type_definitions" => type_definitions(active), "conditions" => conditions },
         tuples]
      end

      def permission_object(pattern)
        "permission:#{object_id_of(pattern)}"
      end

      def role_tuples(policy)
        policy["roles"].flat_map do |role, r|
          r["permissions"].map do |p|
            { "user" => "role:#{object_id_of(role)}#assignee", "relation" => "granted",
              "object" => permission_object(p) }
          end
        end
      end

      def rule_tuples(rule, index, name)
        tuples = [{ "user" => "user:*", "relation" => "active", "object" => "rule:#{index}",
                    "condition" => { "name" => name } },
                  { "user" => "user:*", "relation" => "linked", "object" => "rule:#{index}" }]
        relation = (rule["effect"] == "deny" ? "denied" : "granted") + (reads_resource?(rule["when"]) ? "_r" : "")
        rule["permissions"].each do |p|
          tuples << { "user" => "rule:#{index}#active", "relation" => relation, "object" => permission_object(p) }
          if relation.end_with?("_r")
            tuples << { "user" => "rule:#{index}#linked", "relation" => "#{relation}_any",
                        "object" => permission_object(p) }
          end
        end
        tuples
      end

      def inherited_relation(relation)
        from_parent = { "tupleset" => { "relation" => "parent" }, "computedUserset" => { "relation" => relation } }
        { "union" => { "child" => [direct, { "tupleToUserset" => from_parent }] } }
      end

      def either(left, right)
        { "union" => { "child" => [{ "computedUserset" => { "relation" => left } },
                                   { "computedUserset" => { "relation" => right } }] } }
      end

      def type_definitions(active)
        [{ "type" => "user" },
         { "type" => "role", "relations" => { "assignee" => direct },
           "metadata" => { "relations" => {
             "assignee" => { "directly_related_user_types" => [{ "type" => "user" }] }
           } } },
         { "type" => "rule", "relations" => { "active" => direct, "linked" => direct },
           "metadata" => { "relations" => {
             "active" => { "directly_related_user_types" => active },
             "linked" => { "directly_related_user_types" => [{ "type" => "user", "wildcard" => empty }] }
           } } },
         permission_type]
      end

      def permission_type
        relations = RELATIONS.to_h { |r| [r, r == "parent" ? direct : inherited_relation(r)] }
        # A check gives the resource, so it uses all the rules.
        relations["check_granted"] = either("granted", "granted_r")
        relations["check_denied"] = either("denied", "denied_r")
        { "type" => "permission", "relations" => relations, "metadata" => { "relations" => permission_metadata } }
      end

      def permission_metadata
        linked = [{ "type" => "rule", "relation" => "linked" }]
        { "parent" => { "directly_related_user_types" => [{ "type" => "permission" }] },
          "granted" => { "directly_related_user_types" => [{ "type" => "user" },
                                                           { "type" => "role", "relation" => "assignee" }, *ACTIVE] },
          "denied" => { "directly_related_user_types" => ACTIVE },
          "granted_r" => { "directly_related_user_types" => ACTIVE },
          "denied_r" => { "directly_related_user_types" => ACTIVE },
          "granted_r_any" => { "directly_related_user_types" => linked },
          "denied_r_any" => { "directly_related_user_types" => linked } }
      end
    end
  end
end
