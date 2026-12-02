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

  # The audit actor of the scheduler.
  SCHEDULER_ACTOR = { "id" => "benchdog:scheduler", "name" => "Scheduler" }.freeze

  # Writes each due schedule step into its flag, with a "schedule.apply" audit entry. The
  # evaluator already applies due steps at read time, so this changes no result. Returns the
  # changed flag keys.
  def self.apply_due_schedules(store, environment, now = Time.now)
    seconds = now.to_r
    store.load(environment)["flags"].values.filter_map do |flag|
      due = due_steps(flag, seconds)
      next if due.empty?

      store.write(environment, { "kind" => "putFlag", "flag" => scheduled(flag, seconds) },
                  { "actor" => SCHEDULER_ACTOR, "source" => "worker", "action" => "schedule.apply",
                    "reason" => "Scheduled change at #{due.map { |s| s['at'] }.join(', ')}" })
      flag["key"]
    end
  end

  # The flag with its due steps applied and removed from the schedule.
  def self.scheduled(flag, now)
    later = flag["schedule"].reject { |step| Time.iso8601(step["at"]).to_r <= now }
    result = apply_schedule(flag, now).except("schedule")
    later.empty? ? result : result.merge("schedule" => later)
  end
end
