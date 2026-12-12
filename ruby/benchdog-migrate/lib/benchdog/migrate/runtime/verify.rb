# frozen_string_literal: true

module Benchdog
  module Migrate
    # The offline checks: the invariants of the plan and the full diff of the two sides.
    class Verifier
      def initialize(runtime, manifest)
        @runtime = runtime
        @manifest = manifest
        @sync = Sync.new(runtime, manifest)
      end

      # Runs the checks of a direction and writes a row for each one. The forward direction
      # compares the new side with the transform of the old side.
      def run(direction = "forward")
        results = direction == "forward" ? invariants : []
        results << full_diff(direction) if @manifest.policy["fullDiff"] || direction == "reverse"
        results
      end

      def invariants
        @manifest.invariants.map do |invariant|
          name = invariant.fetch("name")
          mismatches = db.run(@manifest.statement(name)).first["n"].to_i
          keys = mismatches.zero? ? [] : db.run(@manifest.statement("#{name}Keys")).map { |row| row["k"] }
          record("invariant", "forward", total, mismatches, keys, name)
        end
      end

      def full_diff(direction)
        hook = @manifest.hook(direction)
        unless hook || @manifest.statement?("diff#{direction.capitalize}")
          raise Error, "The plan of #{@manifest.id} has no #{direction} transform."
        end

        compared = 0
        mismatches = 0
        keys = []
        each_range do |low, high|
          count, bad, sample = hook ? diff_hook(low, high, hook, direction) : diff_sql(low, high, direction)
          compared += count
          mismatches += bad
          keys.concat(sample)
        end
        # The database counts the mismatches of an expression transform, not the rows.
        record("full_diff", direction, hook ? compared : total, mismatches, keys)
      end

      private

      def db = @runtime.db
      def total = db.run(@manifest.statement("total")).first["n"].to_i

      def record(kind, direction, compared, mismatches, keys, name = nil)
        @runtime.ledger.add_check(@manifest.id, kind:, direction:, name:, rows_compared: compared, mismatches:,
                                                sample_keys: keys)
        { "kind" => kind, "direction" => direction, "name" => name, "rowsCompared" => compared,
          "mismatches" => mismatches, "sampleKeys" => keys.first(20) }
      end

      def each_range
        size = @manifest.backfill["batch"]
        low = nil
        loop do
          statement = low.nil? ? "rangeEndFirst" : "rangeEnd"
          high = db.run(@manifest.statement(statement), { "lo" => low, "limit" => size }).first["hi"]
          break if high.nil?

          yield low, high
          low = high
        end
      end

      def diff_sql(low, high, direction)
        suffix = low.nil? ? "First" : ""
        binds = { "lo" => low, "hi" => high }
        bad = db.run(@manifest.statement("diff#{direction.capitalize}#{suffix}"), binds).first["n"].to_i
        sample = if bad.zero?
                   []
                 else
                   db.run(@manifest.statement("diff#{direction.capitalize}Keys#{suffix}"),
                          binds).map do |row|
                     row["k"]
                   end
                 end
        [0, bad, sample]
      end

      def diff_hook(low, high, hook, direction)
        rows = db.run(@manifest.statement("selectRange#{'First' if low.nil?}"), { "lo" => low, "hi" => high }).to_a
        bad = rows.reject { |row| same?(row, hook, direction) }
        [rows.size, bad.size, bad.map { |row| row[@manifest.key] }]
      end

      def same?(row, hook, direction)
        values = hook.call(row.slice(@manifest.key, *@manifest.reads(direction)))
        @manifest.writes(direction).all? do |column|
          Migrate.compare_values(@sync.pick(values, column), row[column], @manifest.compare)
        end
      end
    end
  end
end
