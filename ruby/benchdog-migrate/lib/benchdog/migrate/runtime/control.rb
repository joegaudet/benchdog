# frozen_string_literal: true

module Benchdog
  module Migrate
    # The phase control of one migration. It reads the facts, asks the phase machine, and
    # writes the result and its effects to the ledger.
    class Control
      AUTOMATION = { "kind" => "automation", "id" => "benchdog-migrate" }.freeze
      DRAIN_FACTOR = 5

      attr_reader :manifest

      def initialize(runtime, manifest)
        @runtime = runtime
        @manifest = manifest
      end

      def id = manifest.id

      def row
        ledger.find(id) || raise(Error, "The migration #{id} is not in the ledger. Run `benchdog-migrate plan`.")
      end

      # Adds the migration to the ledger. A plan can change only before the expand.
      def register(actor)
        found = ledger.find(id)
        return ledger.create(manifest, actor) if found.nil?
        return found if found["plan_hash"] == manifest.plan_hash
        raise Error, "The plan of #{id} changed after the migration started." unless found["phase"] == "planned"

        db.exec("UPDATE #{Ledger::MIGRATIONS} SET plan_hash = ?, updated_at = ? WHERE id = ?",
                [manifest.plan_hash, ledger.now, id])
        ledger.find(id)
      end

      def advance(actor:, approval: nil, attest: {}, reason: nil)
        current = row
        to = Migrate.next_phase(current["phase"])
        if to == "verifying" && current["status"] == "active" && actor["kind"] == "person"
          BackfillRunner.new(@runtime, manifest).finalize(actor["id"])
          current = row
        end
        request = { "action" => "advance", "to" => to, "actor" => actor, "facts" => facts(current, attest) }
        request["approval"] = { "by" => approval } if approval
        commit(current, request, reason)
      end

      # Automation takes the next edge when the phase machine permits it. It gives nil when not.
      def auto_advance
        current = row
        to = Migrate.next_phase(current["phase"])
        return nil unless AUTOMATION_OK.include?(to)

        commit(current, { "action" => "advance", "to" => to, "actor" => AUTOMATION, "facts" => facts(current) }, nil)
      rescue Refused
        nil
      end

      def retreat(to:, actor:, reason: nil)
        commit(row, { "action" => "retreat", "to" => to, "actor" => actor }, reason)
      end

      def rollback(actor:, reason: nil)
        commit(row, { "action" => "rollback", "actor" => actor }, reason)
      end

      # The actions that change only the status: pause, resume, fail and retry.
      def change(action, actor:, reason: nil)
        commit(row, { "action" => action, "actor" => actor }, reason)
      end

      # Sets the percent of the reads that use the new side, in the reads_ramping phase.
      def ramp(percent, actor:, reason: nil)
        current = row
        raise Refused, { "code" => "person_required" } unless actor["kind"] == "person"
        unless current["phase"] == "reads_ramping" && current["status"] == "active"
          raise Refused,
                { "code" => "not_ramping" }
        end
        unless percent.is_a?(Integer) && (0..100).cover?(percent)
          raise Error,
                "The percent must be a whole number from 0 to 100."
        end

        ledger.ramp(id, percent, actor, reason:)
        @runtime.expire!(id)
        percent
      end

      # The facts of the gates (SPEC phases). `attest` has the facts that the database does not
      # show: referenceCount, flagArchived and scaffoldingRemoved.
      def facts(current = row, attest = {})
        entered = Ledger.time(current["phase_entered_at"])
        job = ledger.job(id, "backfill")
        done = job && job["status"] == "succeeded" ? Ledger.time(job["finished_at"]) : nil
        reverse = ledger.latest_checks(id, kind: "full_diff", direction: "reverse", since: entered).first
        offline_facts(done).merge(writer_facts).merge(
          "expandApplied" => manifest.target_columns.all? { |column| db.column?(manifest.table, column) },
          "jobs" => job_counts, "rowsRemaining" => rows_remaining(current, job),
          "shadow" => ledger.counter(id, kind: "shadow", direction: "forward", since: entered),
          "readPercent" => current["read_percent"].to_i,
          "reverseVerifyRunning" => !reverse.nil?,
          "soakHoursElapsed" => current["phase"] == "soaking" ? ((ledger.now - entered) / 3600.0).floor(3) : 0,
          "reverseMismatches" => reverse && reverse["mismatches"].to_i,
          "referenceCount" => attest["referenceCount"],
          "cleanupDeployed" => cleanup_deployed?,
          "dropApplied" => manifest.source_columns.none? { |column| db.column?(manifest.table, column) },
          "flagArchived" => attest["flagArchived"] == true,
          "scaffoldingRemoved" => attest["scaffoldingRemoved"] == true
        )
      end

      private

      def db = @runtime.db
      def ledger = @runtime.ledger
      def state(current) = current.slice("phase", "status")

      def commit(current, request, reason)
        result = Migrate.transition(state(current), request, manifest.policy)
        raise Refused, result unless result["ok"]

        db.transaction do
          applied = ledger.apply(id, action: request["action"], from: state(current),
                                     to: result.slice("phase", "status"),
                                     actor: request["actor"], approved_by: request.dig("approval", "by"), reason:,
                                     read_percent: read_percent(request, result))
          raise Refused, { "code" => "conflict" } unless applied

          effects(request, result)
        end
        @runtime.expire!(id)
        result
      end

      def read_percent(request, result)
        return 100 if result["phase"] == "cut_over" && request["action"] == "advance"
        return 0 if %w[verifying
                       reads_ramping].include?(result["phase"]) && %w[advance retreat].include?(request["action"])

        nil
      end

      def effects(request, result)
        if result["phase"] == "backfilling" && %w[advance retreat].include?(request["action"])
          ledger.cancel_jobs(id, "backfill")
          ledger.create_job(id, "backfill", batch_size: manifest.backfill["batch"])
          ledger.finalized_by(id, nil)
        elsif request["action"] == "retry"
          db.exec("UPDATE #{Ledger::JOBS} SET status = 'pending', attempts = 0, updated_at = ? " \
                  "WHERE migration_id = ? AND status = 'failed'", [ledger.now, id])
        end
      end

      def writer_facts
        now = ledger.now
        live = ledger.writers(id, since: now - @runtime.config.writer_ttl)
        recent = ledger.writers(id, since: now - (@runtime.config.writer_ttl * DRAIN_FACTOR))
        { "writers" => { "registered" => live.size, "ready" => live.count do |writer|
          truthy?(writer["dual_write_ready"])
        end },
          "oldBuildsDrained" => recent.all? { |writer| truthy?(writer["dual_write_ready"]) } }
      end

      def truthy?(value) = [true, 1, "t", "true"].include?(value)

      def job_counts
        jobs = ledger.jobs(id, "backfill").reject { |job| job["status"] == "cancelled" }
        { "total" => jobs.size, "succeeded" => jobs.count { |job| job["status"] == "succeeded" } }
      end

      # After the finalize pass, each row that comes is a dual write: no rows remain.
      def rows_remaining(current, job)
        return nil if job.nil?
        return 0 if job["status"] == "succeeded" && current["finalized_by"]

        binds = { "lo" => job["cursor"] && JSON.parse(job["cursor"]) }
        return db.run(manifest.statement("total")).first["n"].to_i if binds["lo"].nil?

        db.run(manifest.statement("remaining"), binds).first["n"].to_i
      end

      # The checks count only when they ran after the end of the backfill.
      def offline_facts(done)
        return { "invariantsPassed" => false, "offlineMismatches" => nil, "fullDiffPassed" => false } if done.nil?

        checks = ledger.latest_checks(id, kind: "invariant", direction: "forward", since: done)
        diff = ledger.latest_checks(id, kind: "full_diff", direction: "forward", since: done).first
        sum = checks.sum { |check| check["mismatches"].to_i }
        offline = manifest.policy["fullDiff"] ? diff && (diff["mismatches"].to_i + sum) : sum
        { "invariantsPassed" => invariants_passed?(checks), "offlineMismatches" => offline,
          "fullDiffPassed" => !diff.nil? && diff["mismatches"].to_i <= manifest.policy["offlineBudget"] }
      end

      def invariants_passed?(checks)
        manifest.invariants.all? do |invariant|
          checks.any? { |check| check["name"] == invariant["name"] && check["mismatches"].to_i.zero? }
        end
      end

      # The cleanup is live when the model does not read the old columns.
      def cleanup_deployed?
        name = manifest.model_name
        return false unless name && Object.const_defined?(name)

        (manifest.source_columns - Object.const_get(name).ignored_columns.map(&:to_s)).empty?
      end
    end
  end
end
