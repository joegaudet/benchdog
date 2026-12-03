# frozen_string_literal: true

require "time"

module Benchdog
  # Section 8 of spec/OBSERVE.md: the OTLP log record of an event.
  module Observe
    module_function

    # ---- Event records (section 8) ----

    # The largest integer that every language keeps exactly (2^53 - 1).
    SAFE_INTEGER = 9_007_199_254_740_991

    # The OTLP log record of an event.
    def event_record(event)
      time = Time.iso8601(event.fetch("time"))
      attributes = event.fetch("properties").dup
      { "actor" => "user.id", "anonymousId" => "benchdog.anonymous_id", "session" => "session.id" }.each do |field, key|
        attributes[key] = event[field] unless event[field].nil?
      end
      ms = (time.to_r * 1000).to_i
      { "timeUnixNano" => (ms * 1_000_000).to_s, "eventName" => event.fetch("name"),
        "attributes" => otlp_attributes(attributes) }
    end

    # A hash as OTLP attributes, sorted by key in UTF-16 code unit order.
    def otlp_attributes(hash)
      hash.keys.sort_by { |k| k.encode("UTF-16BE").bytes }.map { |k| { "key" => k, "value" => otlp_value(hash[k]) } }
    end

    # A JSON value as an OTLP AnyValue.
    def otlp_value(value)
      case value
      when String then { "stringValue" => value }
      when true, false then { "boolValue" => value }
      when Integer, Float then otlp_number(value)
      when Array then { "arrayValue" => { "values" => value.map { |v| otlp_value(v) } } }
      when Hash then { "kvlistValue" => { "values" => otlp_attributes(value) } }
      else {}
      end
    end

    def otlp_number(value)
      whole = value.is_a?(Integer) || (value.finite? && value == value.floor)
      return { "intValue" => value.to_i.to_s } if whole && value.abs <= SAFE_INTEGER

      { "doubleValue" => value.to_f }
    end
  end
end
