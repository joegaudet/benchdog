# frozen_string_literal: true

require "json"
require "time"

module Benchdog
  # Evaluates Flipper expressions (SPEC section 6).
  module Expression
    TimeValue = Values::TimeValue

    # What an expression can read.
    class Scope
      attr_reader :flag_key, :actor, :now, :segments

      def initialize(flag_key, actor, now, segments)
        @flag_key = flag_key
        @actor = actor
        @now = now
        @segments = segments
      end
    end

    TRUTHY_BOOLEANS = [true, 1, "true", "1"].freeze

    module_function

    def truthy?(value)
      !value.nil? && value != false
    end

    def evaluate(expression, scope)
      run(expression, scope, nil.to_a)
    end

    def run(expression, scope, visiting)
      return expression unless expression.is_a?(Hash)
      return nil unless expression.size == 1

      name, raw = expression.first
      args = (raw.is_a?(Array) ? raw : [raw]).map { |arg| run(arg, scope, visiting) }
      call(name, args, scope, visiting)
    end

    def call(name, args, scope, visiting)
      arity, function = FUNCTIONS[name]
      return nil unless function
      return nil unless arity.nil? || arity == args.size

      function.call(args, scope, visiting)
    end

    def number?(value)
      value.is_a?(Numeric)
    end

    def equal?(left, right)
      return time_equal?(left, right) if left.is_a?(TimeValue) || right.is_a?(TimeValue)
      return left == right if number?(left) && number?(right)
      return false if left.is_a?(Hash) || left.is_a?(Array)

      left.eql?(right)
    end

    def time_equal?(left, right)
      left.is_a?(TimeValue) && right.is_a?(TimeValue) && left.seconds == right.seconds
    end

    # The order of two numbers, two strings (by code point) or two times, else nil.
    def compare(left, right)
      if number?(left) && number?(right) then left <=> right
      elsif left.is_a?(String) && right.is_a?(String) then left.codepoints <=> right.codepoints
      elsif left.is_a?(TimeValue) && right.is_a?(TimeValue) then left.seconds <=> right.seconds
      end
    end

    def ordered(args)
      diff = compare(args[0], args[1])
      !diff.nil? && yield(diff)
    end

    def property(scope, name)
      actor = scope.actor
      return nil unless actor
      return actor["id"] if name == "flipper_id"

      actor["attributes"].to_h[name]
    end

    def in_percentage?(scope, text, pct)
      return false unless number?(pct)

      Benchdog.bucket("#{scope.flag_key}#{Values.string_of(text)}") < pct * 1000
    end

    def segment(scope, name, visiting)
      expression = scope.segments[name]
      return nil if expression.nil? || visiting.include?(name)

      run(expression, scope, visiting + [name])
    end

    # Each function: [arity, or nil for any; ->(args, scope, visiting)].
    FUNCTIONS = {
      "All" => [nil, ->(args, _, _) { args.all? { |a| truthy?(a) } }],
      "Any" => [nil, ->(args, _, _) { args.any? { |a| truthy?(a) } }],
      "Equal" => [2, ->(args, _, _) { equal?(args[0], args[1]) }],
      "NotEqual" => [2, ->(args, _, _) { !equal?(args[0], args[1]) }],
      "GreaterThan" => [2, ->(args, _, _) { ordered(args, &:positive?) }],
      "GreaterThanOrEqualTo" => [2, ->(args, _, _) { ordered(args) { |d| d >= 0 } }],
      "LessThan" => [2, ->(args, _, _) { ordered(args, &:negative?) }],
      "LessThanOrEqualTo" => [2, ->(args, _, _) { ordered(args) { |d| d <= 0 } }],
      "Boolean" => [1, ->(args, _, _) { TRUTHY_BOOLEANS.any? { |t| t.eql?(args[0]) } }],
      "Number" => [1, ->(args, _, _) { Values.to_number(args[0]) }],
      "String" => [1, ->(args, _, _) { Values.string_of(args[0]) }],
      "Time" => [1, ->(args, _, _) { Values.to_time(args[0]) }],
      "Now" => [0, ->(_, scope, _) { TimeValue.new(scope.now) }],
      "Property" => [1, ->(args, scope, _) { property(scope, Values.string_of(args[0])) }],
      "PercentageOfActors" => [2, ->(args, scope, _) { in_percentage?(scope, args[0], args[1]) }],
      "Segment" => [1, ->(args, scope, visiting) { segment(scope, Values.string_of(args[0]), visiting) }]
    }.freeze
  end
end
