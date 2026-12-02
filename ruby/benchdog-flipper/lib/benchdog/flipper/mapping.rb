# frozen_string_literal: true

module Benchdog
  module Flipper
    # The map between a Flipper feature and a Benchdog flag. Flipper keeps only the gates.
    module Mapping
      # The flag fields that Flipper cannot keep, with the capability that each one needs. The
      # other fields that are not "key" or "gates" ("enabled", "tags", "owner") need no capability
      # name: Flipper has no place for them.
      FIELDS = { "type" => "variants", "variations" => "variants", "offVariation" => "variants",
                 "onVariation" => "variants", "fallthrough" => "variants", "rules" => "variants",
                 "prerequisites" => "prerequisites", "schedule" => "schedules" }.freeze

      module_function

      # The flag of a Flipper feature, from its Flipper::GateValues.
      def flag(key, values)
        gates = open_gates({ "boolean" => values.boolean, "actors" => values.actors.to_a.sort,
                             "groups" => values.groups.to_a.sort, "expression" => values.expression,
                             "percentageOfActors" => values.percentage_of_actors,
                             "percentageOfTime" => values.percentage_of_time })
        gates.empty? ? { "key" => key } : { "key" => key, "gates" => gates }
      end

      # The gates without the closed ones. A closed gate is the same as no gate (SPEC section 3).
      def open_gates(gates) = gates.reject { |_, value| closed?(value) }

      def closed?(value)
        value.nil? || value == false || (value.is_a?(Numeric) && value.zero?) || (value.is_a?(Array) && value.empty?)
      end

      # The capability that a flag needs and Flipper does not have, and a message, or nil.
      def missing(flag)
        field = (flag.keys - %w[key gates]).first
        return [FIELDS[field], "Flipper has no \"#{field}\" on a feature"] if field
        return ["segments", "Flipper has no segments"] if segment?(flag.dig("gates", "expression"))

        nil
      end

      def segment?(expression)
        case expression
        when Hash then expression.key?("Segment") || expression.values.any? { |args| segment?(args) }
        when Array then expression.any? { |arg| segment?(arg) }
        else false
        end
      end
    end
  end
end
