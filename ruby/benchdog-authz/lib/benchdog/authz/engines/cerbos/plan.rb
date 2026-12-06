# frozen_string_literal: true

require "json"

module Benchdog
  module Authz
    module Cerbos
      # Translates the condition of a Cerbos query plan to a SPEC 11.3 condition (SPEC 11.7). A
      # node is `{"operator", "operands"}`, `{"name"}` or `{"value"}`, as the Cerbos clients
      # give it. `from_api` makes this shape from the HTTP API (`expression`, `variable`).
      #
      # The result of one node is a hash with one of these keys: "condition", "guard" (a type
      # test, with "x"), "operand" (a value), "type_name" or "type_of" (`type(x)`).
      module Plan
        CEL_TYPES = %w[int uint double list string bool map null_type].freeze
        NUMBER_TYPES = %w[int uint double].freeze
        VARIABLE = /\A(?:request\.resource|R)\.(id|attr\.([A-Za-z_][A-Za-z0-9_]*))\z/
        COMPARE = { "lt" => "lt", "le" => "lte", "lte" => "lte", "gt" => "gt", "ge" => "gte", "gte" => "gte" }.freeze
        ORDER = %w[lt lte gt gte].freeze

        module_function

        # The condition of a plan node.
        def condition(node)
          as_condition(translate(node))
        end

        # A plan operand of the HTTP API as a plan node.
        def from_api(operand)
          if operand.key?("expression")
            expression = operand["expression"]
            return { "operator" => expression["operator"],
                     "operands" => (expression["operands"] || []).map { |o| from_api(o) } }
          end
          return { "name" => operand["variable"] } if operand.key?("variable")

          { "value" => operand["value"] }
        end

        def unsupported(what)
          UnsupportedPlanError.new("Cerbos: the plan has #{what}, which a query plan cannot hold.")
        end

        def operator?(node)
          node.key?("operator")
        end

        def guard?(out)
          out.key?("guard")
        end

        def key(operand)
          JSON.generate(operand)
        end

        def variable(name)
          return { "type_name" => name } if CEL_TYPES.include?(name)

          m = VARIABLE.match(name)
          raise unsupported("the variable #{name}") if m.nil? || m[2] == "bd_has_id"
          return { "operand" => { "ref" => "resource.id" } } if m[1] == "id"
          return { "operand" => { "ref" => "resource.tenant" } } if m[2] == "bd_tenant"

          { "operand" => { "ref" => "resource.attributes.#{m[2]}" } }
        end

        def scalar?(value)
          value.nil? || value.is_a?(String) || value.is_a?(Numeric) || Condition.boolean?(value)
        end

        def value(value)
          return { "operand" => value } if scalar?(value) || (value.is_a?(Array) && value.all? { |v| scalar?(v) })

          raise unsupported("the value #{JSON.generate(value)}")
        end

        def as_condition(out)
          return out["condition"] if out.key?("condition")

          if guard?(out)
            return { "or" => [{ "lt" => [out["x"], 0] }, { "gte" => [out["x"], 0] }] } if out["guard"] == "number"

            raise unsupported("a list type test with no `in` next to it")
          end
          return out["operand"] if out.key?("operand") && Condition.boolean?(out["operand"])

          raise unsupported("a value where a condition must be")
        end

        def operand_of(out)
          return out["operand"] if out.key?("operand")

          raise unsupported("a condition where a value must be")
        end

        # The operands of nested `and` nodes, as one list.
        def conjuncts(node)
          operator?(node) && node["operator"] == "and" ? node["operands"].flat_map { |n| conjuncts(n) } : [node]
        end

        def translate(node)
          return variable(node["name"]) if node.key?("name")
          return value(node["value"]) if node.key?("value")
          raise unsupported("an unknown node") unless operator?(node)

          case node["operator"]
          when "and" then { "condition" => and_of(conjuncts(node).map { |n| translate(n) }) }
          when "if" then conditional(node["operands"])
          else apply(node["operator"], node["operands"].map { |n| translate(n) })
          end
        end

        # `has(x) ? x : null` and `bd_has_id == true ? R.id : null` read a missing value as null.
        def conditional(operands)
          test = operands.fetch(0)
          otherwise = operands.fetch(2)
          out = translate(operands.fetch(1))
          return out if reads_null?(test) && otherwise.key?("value") && otherwise["value"].nil? && out.key?("operand")

          raise unsupported("a conditional value")
        end

        def reads_null?(test)
          return false unless operator?(test)
          return true if test["operator"] == "has"

          first = test["operands"][0]
          test["operator"] == "eq" && first.key?("name") && first["name"].end_with?("bd_has_id")
        end

        def apply(operator, args)
          case operator
          when "or" then either(args)
          when "not" then { "condition" => Condition.negate(as_condition(args[0])) }
          when "type" then { "type_of" => operand_of(args[0]) }
          when "eq", "ne" then equality(operator, args.fetch(0), args.fetch(1))
          when "in" then { "condition" => { "in" => [operand_of(args[0]), operand_of(args[1])] } }
          else compare(operator, args)
          end
        end

        # `type(x) == int || type(x) == uint || type(x) == double` is one number guard.
        def either(args)
          if args.all? { |a| guard?(a) } && args.map { |g| key(g["x"]) }.uniq.size == 1
            return args.find { |g| g["guard"] == "number" } || args[0]
          end

          { "condition" => Condition.combine("or", args.map { |a| as_condition(a) }) }
        end

        def equality(operator, left, right)
          if left.key?("type_of") && right.key?("type_name") && operator == "eq"
            return { "guard" => "number", "x" => left["type_of"] } if NUMBER_TYPES.include?(right["type_name"])
            return { "guard" => "list", "x" => left["type_of"] } if right["type_name"] == "list"
          end
          { "condition" => { operator => [operand_of(left), operand_of(right)] } }
        end

        def compare(operator, args)
          name = COMPARE[operator]
          raise unsupported("the operator #{operator}") unless name

          { "condition" => { name => [operand_of(args[0]), operand_of(args[1])] } }
        end

        # `and`. A guard is dropped when a comparison next to it tests the same value: the
        # comparisons of SPEC 11.3 are false for other types.
        def and_of(args)
          parts = args.reject { |a| guard?(a) }.map { |a| as_condition(a) }
          args.select { |a| guard?(a) }.each do |g|
            parts << as_condition(g) unless implied?(g, parts)
          end
          Condition.combine("and", parts)
        end

        def implied?(guard, parts)
          parts.any? do |part|
            next false unless part.is_a?(Hash)

            name, operands = part.first
            next name == "in" && key(operands[1]) == key(guard["x"]) if guard["guard"] == "list"

            ORDER.include?(name) && operands.any? { |o| key(o) == key(guard["x"]) }
          end
        end
      end
    end
  end
end
