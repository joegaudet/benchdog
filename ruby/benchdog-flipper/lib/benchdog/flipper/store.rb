# frozen_string_literal: true

require "digest"

module Benchdog
  module Flipper
    # A Benchdog store that reads and writes through a Flipper adapter, so Benchdog and the
    # dashboard work on existing Flipper data. One store is one environment. Flipper has no audit
    # log, so the Benchdog audit entries go to `audit`: an object with `audit_log(environment)` and
    # `append(environment, entry)`.
    #
    #   store = Benchdog::Flipper::Store.new(Flipper.adapter, environment: "production")
    class Store
      CAPABILITIES = %w[boolean actors groups percentageOfActors percentageOfTime expressions write].freeze

      def initialize(adapter, environment:, audit: MemoryAuditLog.new)
        @flipper = ::Flipper.new(adapter)
        @environment = environment
        @audit = audit
        @lock = Mutex.new
      end

      def capabilities = CAPABILITIES

      def load(environment)
        return Benchdog::Store.empty_set(environment) unless environment == @environment

        values = @flipper.adapter.get_all
        flags = values.keys.sort.to_h { |key| [key, Mapping.flag(key, ::Flipper::GateValues.new(values[key]))] }
        Benchdog::Store.empty_set(environment).merge("flags" => flags)
      end

      # The data and the last audit hash: a change made outside Benchdog also changes it.
      def version(environment)
        last = audit_log(environment).last
        Digest::SHA256.hexdigest(Audit.canonical_json(load(environment)) + (last ? last["hash"] : ""))
      end

      def write(environment, change, audit)
        @lock.synchronize do
          check(environment, change)
          entry = Benchdog::Store.next_audit_entry(environment, audit_log(environment).last, load(environment),
                                                   change, audit)
          change["kind"] == "putFlag" ? put(change["flag"]) : @flipper.remove(change["key"])
          @audit.append(environment, entry)
          entry
        end
      end

      def audit_log(environment) = environment == @environment ? @audit.audit_log(environment) : []

      private

      def check(environment, change)
        unless environment == @environment
          raise CapabilityMissing.new("environments", "The Flipper store has one environment: #{@environment}")
        end
        raise CapabilityMissing.new("segments", "Flipper has no segments") if change["kind"].end_with?("Segment")

        capability, message = Mapping.missing(change["flag"].to_h)
        raise CapabilityMissing.new(capability, message.to_s) if message
      end

      def put(flag)
        feature = @flipper[flag["key"]]
        feature.add
        feature.clear
        gates = Mapping.open_gates(flag["gates"].to_h)
        feature.enable if gates["boolean"]
        gates["actors"].to_a.each { |id| feature.enable_actor(::Flipper::Actor.new(id)) }
        gates["groups"].to_a.each { |name| feature.enable_group(name) }
        feature.enable_expression(gates["expression"]) if gates.key?("expression")
        feature.enable_percentage_of_actors(gates["percentageOfActors"]) if gates.key?("percentageOfActors")
        feature.enable_percentage_of_time(gates["percentageOfTime"]) if gates.key?("percentageOfTime")
      end
    end

    # Audit entries in memory, for a store that has no audit log.
    class MemoryAuditLog
      def initialize
        @entries = {}
        @lock = Mutex.new
      end

      def audit_log(environment) = @lock.synchronize { Benchdog::Store.copy(@entries[environment].to_a) }

      def append(environment, entry)
        @lock.synchronize { @entries[environment] = @entries[environment].to_a + [Benchdog::Store.copy(entry)] }
      end
    end
  end
end
