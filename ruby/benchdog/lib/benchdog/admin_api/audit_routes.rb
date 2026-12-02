# frozen_string_literal: true

module Benchdog
  # The routes for the audit log, approvals, usage and the cron.
  class AdminApi
    private

    def audit(request, name)
      _, env = authorize(request, name, "viewer")
      q = request.query
      limit = number(q["limit"], 50.0)
      limit = 50 if limit.zero? || limit.nan?
      before = q.key?("before") ? number(q["before"], Float::NAN) : Float::INFINITY
      matching = @store.audit_log(env).reverse.select do |e|
        e["seq"] < before && (!q.key?("flag") || e["flag"] == q["flag"]) &&
          (!q.key?("actor") || e["actor"]["id"] == q["actor"])
      end
      entries = matching.first(limit.clamp(1, 500).to_i)
      json({ "entries" => entries, "next" => matching.size > entries.size ? entries.last["seq"] : nil })
    end

    # A query number, as JavaScript's Number() reads it: no value gives the default.
    def number(text, default)
      if text.nil?
        default
      else
        Float(text.empty? ? "0" : text, exception: false) || Float::NAN
      end
    end

    def audit_export(request, name)
      _, env = authorize(request, name, "viewer")
      entries = @store.audit_log(env)
      format = request.query.fetch("format", "json")
      if format == "csv"
        return [200, { "content-type" => "text/csv; charset=utf-8",
                       "content-disposition" => "attachment; filename=\"benchdog-audit-#{env}.csv\"" },
                [Audit.csv(entries)]]
      end
      raise invalid("\"format\" must be csv or json") unless format == "json"

      json(entries, 200, { "content-disposition" => "attachment; filename=\"benchdog-audit-#{env}.json\"" })
    end

    def audit_verify(request, name)
      _, env = authorize(request, name, "viewer")
      json(Audit.verify_chain(@store.audit_log(env)))
    end

    def approvals(request, name)
      _, env = authorize(request, name, "viewer")
      json({ "approvals" => @approvals.list(env, "pending") })
    end

    def decide(request, name, id, decision)
      user, env = authorize(request, name, "approver")
      reason = read_reason(request.body["reason"])
      approval = @approvals.get(env, id) or raise not_found("No approval \"#{id}\"")
      if approval["requestedBy"] == user["id"]
        raise Problem.new(403, "FORBIDDEN", "A second person must decide a request")
      end

      decided = @approvals.decide(env, id, { "state" => decision == "approve" ? "approved" : "rejected",
                                             "decidedBy" => user["id"], "decisionReason" => reason })
      raise Problem.new(409, "CONFLICT", "The request is already #{approval['state']}") unless decided
      return json(decided) if decision == "reject"

      text = "#{approval['reason']} (asked by #{approval['requestedBy']}; approved: #{reason})"
      write(env, decided["change"], audit_input(request, user, text, "approval.approve"))
      @approvals.set_state(env, id, "applied")
      json(decided.merge("state" => "applied"))
    end

    def usage(request, name)
      _, env = authorize(request, name, "viewer")
      last_changed = @store.audit_log(env).filter_map { |e| [e["flag"], e["at"]] if e["flag"] }.to_h
      json({ "flags" => Benchdog.stale_flags(@store.load(env), last_changed, days: @options.fetch(:stale_days, 30)) })
    end

    def cron(request)
      secret = @options[:cron_secret]
      unless secret && request.header("Authorization") == "Bearer #{secret}"
        raise Problem.new(401, "UNAUTHENTICATED", "The cron secret is wrong or not set")
      end

      applied = @environments.to_h do |e|
        keys = Benchdog.apply_due_schedules(@store, e[:name])
        @feed.publish(e[:name]) if keys.any?
        [e[:name], keys]
      end
      json({ "applied" => applied })
    end
  end
end
