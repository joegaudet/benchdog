# frozen_string_literal: true

# The client payload.
module Benchdog
  # The tag that makes a flag visible to browsers.
  CLIENT_TAG = "client"

  # The flag values for one context, for a browser (SPEC section 9). Only the flags with the
  # "client" tag are in it. rules adds the Observe rules (OBSERVE.md section 7).
  def self.client_payload(flag_set, context, groups: {}, now: Time.now, rules: nil)
    clock = -> { now.to_r }
    flags = flag_set["flags"].select { |_, flag| flag["tags"].to_a.include?(CLIENT_TAG) }.to_h do |key, _|
      result = evaluate(flag_set, key, context, nil, groups: groups, clock: clock)
      [key, { "value" => result.value, "variation" => result.variation }]
    end
    { "environment" => flag_set["environment"], "generatedAt" => Store.iso_time(now), "flags" => flags,
      "rules" => rules }.compact
  end
end
