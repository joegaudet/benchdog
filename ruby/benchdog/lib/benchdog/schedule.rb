# frozen_string_literal: true

require "time"

# The Benchdog core.
module Benchdog
  # Applies the schedule steps at or before `now` (in seconds) (SPEC section 4).
  def self.apply_schedule(flag, now)
    due = due_steps(flag, now)
    return flag if due.empty?

    start = flag.merge("gates" => flag["gates"].to_h.dup)
    due.reduce(start) { |result, step| apply_step(result, step["set"]) }
  end

  # The steps at or before `now`, by time, then in their order in the array.
  def self.due_steps(flag, now)
    flag["schedule"].to_a
                    .each_with_index
                    .map { |step, index| [step, index, Time.iso8601(step["at"]).to_r] }
                    .select { |_, _, at| at <= now }
                    .sort_by { |_, index, at| [at, index] }
                    .map(&:first)
  end

  def self.apply_step(flag, set)
    result = flag.merge(set.slice("enabled", "fallthrough"))
    result["gates"] = flag["gates"].merge(set["gates"].to_h)
    result
  end
end
