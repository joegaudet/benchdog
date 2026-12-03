# frozen_string_literal: true

module Benchdog
  module Authz
    # Turns a query plan (SPEC 11.7) into the filter of an ORM. The negations go down to the
    # comparisons, and each comparison gets the SQL form that keeps the null rules of SPEC 11.3.
    # The builder has `always`, `never`, `and(parts)`, `or(parts)` and
    # `compare(field, op, value)`, with op one of eq ne lt lte gt gte in not_in null not_null.
    module Filter
      FLIP = { "lt" => "gt", "lte" => "gte", "gt" => "lt", "gte" => "lte" }.freeze
      NEGATE = { "lt" => "gte", "lte" => "gt", "gt" => "lte", "gte" => "lt" }.freeze

      module_function

      def build(plan, fields, builder)
        return builder.always if plan == "always"
        return builder.never if plan == "never"

        walk(plan["condition"], true, fields, builder)
      end

      def walk(condition, positive, fields, builder)
        return condition == positive ? builder.always : builder.never if Condition.boolean?(condition)

        operator = condition.keys.first
        return walk(condition["not"], !positive, fields, builder) if operator == "not"

        if %w[and or].include?(operator)
          parts = condition[operator].map { |c| walk(c, positive, fields, builder) }
          return (operator == "and") == positive ? all(parts, builder) : any(parts, builder)
        end
        left, right = condition[operator]
        atom(operator, left, right, positive, fields, builder)
      end

      def all(parts, builder)
        return builder.always if parts.empty?

        parts.size == 1 ? parts.first : builder.and(parts)
      end

      def any(parts, builder)
        return builder.never if parts.empty?

        parts.size == 1 ? parts.first : builder.or(parts)
      end

      def column(fields, ref)
        field = fields.respond_to?(:call) ? fields.call(ref) : fields[ref]
        raise UnsupportedPlanError, "No column for #{ref}: the plan cannot be a filter." unless field

        field
      end

      def atom(operator, left, right, positive, fields, builder)
        refs = [left, right].count { |o| Condition.ref?(o) }
        raise UnsupportedPlanError, "A comparison of two values is not a filter." if refs.zero?
        raise UnsupportedPlanError, "A comparison of two columns is not a filter." if refs == 2
        return in_atom(left, right, positive, fields, builder) if operator == "in"

        operator = FLIP.fetch(operator, operator) unless Condition.ref?(left)
        ref, value = Condition.ref?(left) ? [left, right] : [right, left]
        field = column(fields, ref["ref"])
        raise UnsupportedPlanError, "A list value is not a filter." if value.is_a?(Array)

        if %w[eq
              ne].include?(operator)
          equal_atom(field, operator, value, positive,
                     builder)
        else
          order_atom(field, operator, value, positive, builder)
        end
      end

      def equal_atom(field, operator, value, positive, builder)
        equal = (operator == "eq") == positive
        return builder.compare(field, equal ? "null" : "not_null", nil) if value.nil?
        return builder.compare(field, "eq", value) if equal

        any([builder.compare(field, "ne", value), builder.compare(field, "null", nil)], builder)
      end

      # lt, lte, gt, gte: false for a value that is not a number (SPEC 11.3).
      def order_atom(field, operator, value, positive, builder)
        return positive ? builder.never : builder.always unless Condition.number?(value)
        return builder.compare(field, operator, value) if positive

        any([builder.compare(field, NEGATE[operator], value), builder.compare(field, "null", nil)], builder)
      end

      def in_atom(left, right, positive, fields, builder)
        raise UnsupportedPlanError, "`in` with a column as the list is not a filter." unless Condition.ref?(left)

        field = column(fields, left["ref"])
        return positive ? builder.never : builder.always unless right.is_a?(Array)

        values = right.compact
        has_null = values.size != right.size
        return in_list(field, values, has_null, builder) if positive

        not_in_list(field, values, has_null, builder)
      end

      def in_list(field, values, has_null, builder)
        any([*(values.empty? ? [] : [builder.compare(field, "in", values)]),
             *(has_null ? [builder.compare(field, "null", nil)] : [])], builder)
      end

      def not_in_list(field, values, has_null, builder)
        not_in = values.empty? ? [] : [builder.compare(field, "not_in", values)] # : Array[untyped]
        return all([*not_in, builder.compare(field, "not_null", nil)], builder) if has_null
        return builder.always if values.empty?

        any([*not_in, builder.compare(field, "null", nil)], builder)
      end
    end
  end
end
