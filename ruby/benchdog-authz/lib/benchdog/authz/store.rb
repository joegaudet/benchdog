# frozen_string_literal: true

require "time"

module Benchdog
  # The authz store and its audit chain (SPEC 11.10).
  module Authz
    # The audit of a change that gives no audit input (a change in code).
    CODE_AUDIT = { "actor" => { "id" => "benchdog:code" }, "source" => "code" }.freeze

    module_function

    # A grant as the audit chain keeps it: with "effect", and no nil fields.
    def grant_record(grant)
      { "subject" => grant["subject"], "role" => grant["role"], "effect" => grant["effect"] || "allow",
        **(grant["tenant"] ? { "tenant" => grant["tenant"] } : {}),
        **resource_record(grant["resource"]) }
    end

    def resource_record(resource)
      resource ? { "resource" => { "kind" => resource["kind"], "id" => resource["id"] } } : {}
    end

    def role_record(name, role)
      { "name" => name, "permissions" => role["permissions"].dup,
        **(role["description"] ? { "description" => role["description"] } : {}) }
    end

    def same_grant?(left, right)
      Condition.json_equal(grant_record(left), grant_record(right))
    end

    # The next entry of the authz audit chain (SPEC 11.10), sealed.
    def next_audit_entry(last, action, before, after, input, now)
      body = { "seq" => (last ? last["seq"] : 0) + 1, "at" => Time.at(now).utc.iso8601,
               "environment" => "authz", "action" => action, "actor" => input["actor"], "source" => input["source"],
               **(input["reason"] ? { "reason" => input["reason"] } : {}),
               "before" => before, "after" => after, "prevHash" => last ? last["hash"] : Audit::GENESIS_HASH }
      body.merge("hash" => Audit.hash_entry(body))
    end

    # An authz store in memory: grants, roles and the audit chain (SPEC 11.10). The changes run
    # one after the other, so two changes cannot take the same audit seq.
    class MemoryGrantStore
      def initialize(clock: -> { Time.now.to_i })
        @grants = []
        @roles = {}
        @log = []
        @clock = clock
        @lock = Mutex.new
      end

      def grants_for(subject)
        @lock.synchronize { @grants.select { |g| g["subject"] == subject }.map { |g| Marshal.load(Marshal.dump(g)) } }
      end

      def list
        @lock.synchronize { Marshal.load(Marshal.dump(@grants)) }
      end

      def grant(grant, audit = nil)
        @lock.synchronize do
          next if @grants.any? { |g| Authz.same_grant?(g, grant) }

          @grants << Marshal.load(Marshal.dump(grant))
          write("authz.grant.create", nil, Authz.grant_record(grant), audit)
        end
      end

      def revoke(grant, audit = nil)
        @lock.synchronize do
          before = @grants.size
          @grants.reject! { |g| Authz.same_grant?(g, grant) }
          write("authz.grant.delete", Authz.grant_record(grant), nil, audit) if @grants.size != before
        end
      end

      def roles
        @lock.synchronize { Marshal.load(Marshal.dump(@roles)) }
      end

      def put_role(name, role, audit = nil)
        @lock.synchronize do
          old = @roles[name]
          @roles[name] = Marshal.load(Marshal.dump(role))
          write(old ? "authz.role.update" : "authz.role.create",
                old ? Authz.role_record(name, old) : nil, Authz.role_record(name, role), audit)
        end
      end

      def delete_role(name, audit = nil)
        @lock.synchronize do
          old = @roles.delete(name)
          write("authz.role.delete", Authz.role_record(name, old), nil, audit) if old
        end
      end

      def audit_log
        @lock.synchronize { Marshal.load(Marshal.dump(@log)) }
      end

      private

      def write(action, before, after, audit)
        @log << Authz.next_audit_entry(@log.last, action, before, after, audit || CODE_AUDIT, @clock.call)
      end
    end
  end
end
