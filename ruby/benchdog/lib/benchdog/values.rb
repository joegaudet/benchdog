# frozen_string_literal: true

require "json"
require "time"

module Benchdog
  # The value conversions of the expression functions (SPEC sections 6.1 and 6.5).
  module Values
    # A point in time, as seconds since the Unix epoch. It is never equal to a number.
    class TimeValue
      attr_reader :seconds

      def initialize(seconds)
        @seconds = seconds
      end
    end

    DECIMAL = /\A-?\d+(\.\d+)?\z/

    module_function

    def to_number(value)
      return value if value.is_a?(Numeric)
      return nil unless value.is_a?(String) && DECIMAL.match?(value)

      value.include?(".") ? Float(value) : Integer(value, 10)
    end

    def to_time(value)
      return TimeValue.new(value) if value.is_a?(Numeric)
      return nil unless value.is_a?(String)

      TimeValue.new(Time.iso8601(value).to_r)
    rescue ArgumentError
      nil
    end

    # String(x) of SPEC section 6.5.
    def string_of(value)
      case value
      when nil then ""
      when Float then value.finite? && value == value.floor ? value.to_i.to_s : value.to_s
      when TimeValue then Time.at(value.seconds).utc.iso8601
      when Hash, Array then JSON.generate(value)
      else value.to_s
      end
    end
  end
end
