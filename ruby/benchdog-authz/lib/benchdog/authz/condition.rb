# frozen_string_literal: true

module Benchdog
  module Authz
    # Conditions (SPEC 11.3): evaluation and partial evaluation. A reference to a missing value is
    # nil. A scope is a hash with the keys "principal", "resource" and "context". A key that the
    # scope does not have is unknown in a partial evaluation.
    module Condition
      UNKNOWN = Object.new.freeze
      COMPARISONS = %w[lt lte gt gte].freeze

      module_function

      def ref?(operand)
        operand.is_a?(Hash) && operand.key?("ref")
      end

      def read(scope, path)
        value = scope
        path.split(".").each do |part|
          return UNKNOWN if value.equal?(UNKNOWN)
          return nil unless value.is_a?(Hash)
          return (value.equal?(scope) ? UNKNOWN : nil) unless value.key?(part)

          value = value[part]
        end
        value
      end

      def value(operand, scope)
        ref?(operand) ? read(scope, operand["ref"]) : operand
      end

      def boolean?(value)
        value.equal?(true) || value.equal?(false)
      end

      def number?(value)
        value.is_a?(Numeric)
      end

      # JSON equality (SPEC 11.3.1). A boolean is never equal to a number.
      def json_equal(left, right)
        return list_equal(left, right) if left.is_a?(Array) || right.is_a?(Array)
        return object_equal(left, right) if left.is_a?(Hash) && right.is_a?(Hash)
        return left.equal?(right) if boolean?(left) || boolean?(right)
        return left == right if number?(left) && number?(right)

        left.instance_of?(right.class) && left == right
      end

      def list_equal(left, right)
        left.is_a?(Array) && right.is_a?(Array) && left.size == right.size &&
          left.zip(right).all? { |x, y| json_equal(x, y) }
      end

      def object_equal(left, right)
        left.keys.sort == right.keys.sort && left.all? { |k, v| json_equal(v, right[k]) }
      end

      def compare(operator, left, right)
        case operator
        when "eq" then json_equal(left, right)
        when "ne" then !json_equal(left, right)
        when "in" then right.is_a?(Array) && right.any? { |x| json_equal(left, x) }
        else numeric?(operator, left, right)
        end
      end

      def numeric?(operator, left, right)
        return false unless number?(left) && number?(right)

        case operator
        when "lt" then left < right
        when "lte" then left <= right
        when "gt" then left > right
        else left >= right
        end
      end

      # Evaluates a condition. A root that the scope does not have is nil, as any missing value.
      def evaluate(condition, scope)
        out = partial(condition, scope)
        return out if boolean?(out)

        evaluate(out, %w[principal resource context].to_h { |k| [k, scope[k]] })
      end

      # Replaces each reference that the scope can read with its value, and simplifies.
      def partial(condition, scope)
        return condition if boolean?(condition)

        operator = condition.keys.first
        case operator
        when "and", "or" then combine(operator, condition[operator].map { |c| partial(c, scope) })
        when "not" then negate(partial(condition["not"], scope))
        else partial_compare(operator, condition[operator], scope)
        end
      end

      def partial_compare(operator, operands, scope)
        left, right = operands
        a = value(left, scope)
        b = value(right, scope)
        if a.equal?(UNKNOWN) || b.equal?(UNKNOWN)
          return { operator => [a.equal?(UNKNOWN) ? left : a, b.equal?(UNKNOWN) ? right : b] }
        end

        compare(operator, a, b)
      end

      # "and" or "or" with constant folding.
      def combine(operator, parts)
        unit = operator == "and"
        rest = [] # : Array[untyped]
        parts.each do |part|
          return !unit if part.equal?(!unit)
          next if part.equal?(unit)

          rest << part
        end
        return unit if rest.empty?
        return rest.first if rest.size == 1

        { operator => rest }
      end

      def negate(condition)
        return !condition if boolean?(condition)
        return condition["not"] if condition.key?("not")

        { "not" => condition }
      end
    end
  end
end
