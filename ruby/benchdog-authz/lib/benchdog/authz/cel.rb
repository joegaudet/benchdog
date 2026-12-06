# frozen_string_literal: true

require "json"

module Benchdog
  module Authz
    # Conditions (SPEC 11.3) as CEL expressions, for the engines that use CEL (Cerbos and
    # OpenFGA). It is a port of `celCondition` in @benchdog-ts/authz.
    module Cel
      COMPARE = { "lt" => "<", "lte" => "<=", "gt" => ">", "gte" => ">=" }.freeze

      module_function

      def literal(value)
        value.is_a?(Array) ? "[#{value.map { |x| literal(x) }.join(', ')}]" : JSON.generate(value)
      end

      def number_guard(text)
        "(type(#{text}) == int || type(#{text}) == uint || type(#{text}) == double)"
      end

      # Writes a condition as a CEL expression. The block writes a reference; it must give
      # `null` for a missing value. Each comparison has a type guard, so that a CEL error never
      # takes the place of `false`: under `!`, an error does not give `true`. When the result is
      # known without the references, it is written as `true` or `false`, because the CEL type
      # check rejects some of these expressions.
      def condition(condition, &ref)
        return condition.to_s if Condition.boolean?(condition)

        operator = condition.keys.first
        case operator
        when "and", "or"
          parts = condition[operator].map { |c| condition(c, &ref) }
          "(#{parts.join(operator == 'and' ? ' && ' : ' || ')})"
        when "not" then "!#{condition(condition['not'], &ref)}"
        else comparison(operator, condition, &ref)
        end
      end

      def known?(operator, left, right)
        ref = Condition.method(:ref?)
        (!ref.call(left) && !ref.call(right)) ||
          (COMPARE.key?(operator) && [left, right].any? { |o| !ref.call(o) && !o.is_a?(Numeric) }) ||
          (operator == "in" && !ref.call(right) && !right.is_a?(Array))
      end

      def comparison(operator, condition, &ref)
        left, right = condition[operator]
        return Condition.evaluate(condition, {}).to_s if known?(operator, left, right)

        a = Condition.ref?(left) ? ref.call(left["ref"]) : literal(left)
        b = Condition.ref?(right) ? ref.call(right["ref"]) : literal(right)
        case operator
        when "eq" then "(#{a} == #{b})"
        when "ne" then "(#{a} != #{b})"
        when "in" then Condition.ref?(right) ? "(type(#{b}) == list && #{a} in #{b})" : "(#{a} in #{b})"
        when *COMPARE.keys then order(operator, [left, right], [a, b])
        else raise ArgumentError, "Authz: \"#{operator}\" is not a condition of SPEC 11.3."
        end
      end

      def order(operator, operands, texts)
        guards = operands.each_index.select { |i| Condition.ref?(operands[i]) }.map { |i| number_guard(texts[i]) }
        "(#{[*guards, "#{texts[0]} #{COMPARE[operator]} #{texts[1]}"].join(' && ')})"
      end
    end
  end
end
