# frozen_string_literal: true

require "json"
require "time"

module Benchdog
  # What a store can do. The dashboard hides the controls for a missing capability. The Benchdog
  # stores have each one. A foreign backend can also have "nativeAudit".
  CAPABILITIES = %w[boolean actors groups percentageOfActors percentageOfTime expressions variants
                    jsonValues segments environments schedules approvals prerequisites write].freeze

  # Raised when a change names a flag or a segment that does not exist.
  class NotFoundError < StandardError; end

  # Raised when a write needs a capability that the store does not have.
  class CapabilityMissing < StandardError
    attr_reader :capability

    def initialize(capability, message)
      super(message)
      @capability = capability
    end
  end

  # The parts that each store shares. A change is a JSON hash: {"kind" => "putFlag", "flag" => ...},
  # "deleteFlag" with "key", "putSegment" with "name" and "expression", "deleteSegment" with "name".
  # An audit input has "actor", "source", and can have "reason" and "action".
  module Store
    module_function

    EMPTY_SET = JSON.parse(%({"flags": {}, "segments": {}})).freeze

    def empty_set(environment) = copy(EMPTY_SET).merge("environment" => environment)

    # A deep copy with JSON semantics, so a caller cannot change the stored data.
    def copy(value) = JSON.parse(JSON.generate(value))

    def iso_time(time) = time.utc.iso8601(3).sub(/\.000Z\z/, "Z")

    # The audit fields of a change, before the entry is sealed.
    def describe_change(set, change)
      case change.fetch("kind")
      when "putFlag" then describe_put_flag(set, change["flag"])
      when "deleteFlag" then describe_delete_flag(set, change["key"])
      when "putSegment" then describe_put_segment(set, change["name"], change["expression"])
      when "deleteSegment" then describe_delete_segment(set, change["name"])
      else raise ArgumentError, "Unknown change kind #{change['kind'].inspect}"
      end
    end

    def describe_put_flag(set, flag)
      before = set["flags"][flag["key"]]
      { "action" => before ? "flag.update" : "flag.create", "flag" => flag["key"], "before" => before, "after" => flag }
    end

    def describe_delete_flag(set, key)
      before = set["flags"][key] or raise NotFoundError, "No flag \"#{key}\""
      { "action" => "flag.delete", "flag" => key, "before" => before, "after" => nil }
    end

    def describe_put_segment(set, name, expression)
      segments = set["segments"].to_h
      action = segments.key?(name) ? "segment.update" : "segment.create"
      before = segments.key?(name) ? { "expression" => segments[name] } : nil
      { "action" => action, "segment" => name, "before" => before, "after" => { "expression" => expression } }
    end

    def describe_delete_segment(set, name)
      segments = set["segments"].to_h
      raise NotFoundError, "No segment \"#{name}\"" unless segments.key?(name)

      { "action" => "segment.delete", "segment" => name, "before" => { "expression" => segments[name] },
        "after" => nil }
    end

    # Applies a change to a copy of a flag set.
    def apply_change(set, change)
      result = copy(set)
      result["segments"] = result["segments"].to_h
      case change["kind"]
      when "putFlag" then result["flags"][change["flag"]["key"]] = copy(change["flag"])
      when "deleteFlag" then result["flags"].delete(change["key"])
      when "putSegment" then result["segments"][change["name"]] = copy(change["expression"])
      when "deleteSegment" then result["segments"].delete(change["name"])
      end
      result
    end

    # Builds and seals the next audit entry of a chain. `last` is the last entry, or nil.
    def next_audit_entry(environment, last, set, change, input, now = Time.now)
      described = describe_change(set, change)
      entry = { "seq" => (last ? last["seq"] : 0) + 1, "at" => iso_time(now), "environment" => environment }
      entry.merge!(described.slice("flag", "segment"))
      entry["action"] = input["action"] || described["action"]
      entry.merge!(copy(input.slice("actor", "source", "reason")))
      entry.merge!(copy(described.slice("before", "after")))
      entry["prevHash"] = last ? last["hash"] : Audit::GENESIS_HASH
      entry.merge("hash" => Audit.hash_entry(entry))
    end
  end

  # A store in memory, for tests and single-process apps.
  class MemoryStore
    def initialize
      @sets = {}
      @logs = {}
      @versions = Hash.new(0)
      @lock = Mutex.new
    end

    def capabilities = CAPABILITIES

    # The flag set of an environment. An unknown environment is an empty flag set.
    def load(environment)
      @lock.synchronize { Store.copy(@sets[environment] || Store.empty_set(environment)) }
    end

    # A tag that changes on each write to the environment.
    def version(environment) = @lock.synchronize { @versions[environment].to_s }

    # Applies the change and appends its audit entry in one step. Returns the entry.
    def write(environment, change, audit)
      @lock.synchronize do
        set = @sets[environment] || Store.empty_set(environment)
        log = @logs[environment] || []
        entry = Store.next_audit_entry(environment, log.last, set, change, audit)
        @sets[environment] = Store.apply_change(set, change)
        @logs[environment] = log + [entry]
        @versions[environment] += 1
        Store.copy(entry)
      end
    end

    # The audit entries of an environment, oldest first.
    def audit_log(environment) = @lock.synchronize { Store.copy(@logs[environment].to_a) }
  end
end
