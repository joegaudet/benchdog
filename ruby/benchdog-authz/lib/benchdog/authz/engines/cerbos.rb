# frozen_string_literal: true

require "securerandom"
require "benchdog/authz"
require_relative "http"
require_relative "cerbos/policies"
require_relative "cerbos/plan"

module Benchdog
  module Authz
    # The Cerbos engine adapter, over the Cerbos HTTP API. Put the two policies of
    # `Cerbos.policies` in the Cerbos policy store (for example as JSON files in the disk
    # store). The engine does not write policies.
    class CerbosEngine
      PLAN_KINDS = { "KIND_ALWAYS_ALLOWED" => "always", "KIND_ALWAYS_DENIED" => "never" }.freeze
      ORDER = [%w[role role], %w[permission permission], %w[allow rule]].freeze

      def initialize(url: "http://127.0.0.1:3592", resource_kind: "benchdog", version: "default", headers: {})
        @http = HttpClient.new(url, "Cerbos", headers)
        @kind = resource_kind
        @version = version
      end

      def check(principal, action, resource, context = {})
        permission = "#{resource['kind']}.#{action}"
        cerbos_action = Cerbos.action_of(permission)
        results = check_resources(principal_of(principal, permission, context), resource_of(resource), cerbos_action)
        decision, explain = results
        output = ((explain && explain["outputs"]) || []).find { |o| o["action"] == Cerbos::EXPLAIN_ACTION }
        if decision.nil? || output.nil? || output["error"]
          raise "Cerbos: no explain output for #{@kind}_explain. #{output && output['error']}"
        end

        decision_of(decision.dig("actions", cerbos_action) == "EFFECT_ALLOW", output["val"])
      end

      def check_many(principal, checks, context = {})
        checks.map { |c| check(principal, c["action"], c["resource"], context) }
      end

      def plan(principal, action, kind, context = {})
        permission = "#{kind}.#{action}"
        filter = @http.call("POST", "/api/plan/resources",
                            { "requestId" => SecureRandom.uuid, "action" => Cerbos.action_of(permission),
                              "principal" => principal_of(principal, permission, context),
                              "resource" => { "kind" => @kind, "policyVersion" => @version } })["filter"] || {}
        return PLAN_KINDS.fetch(filter["kind"], "never") unless filter["kind"] == "KIND_CONDITIONAL"

        Authz.to_plan(Cerbos::Plan.condition(Cerbos::Plan.from_api(filter["condition"])))
      end

      # True when Cerbos has a policy for the resource kind.
      def loaded?(principal)
        resource = resource_of({ "kind" => "benchdog", "id" => "probe" })
        results = check_resources(principal_of(principal, "benchdog.probe", {}), resource, "benchdog:probe",
                                  include_meta: true)
        # With no policy, Cerbos gives `NO_MATCH` as the matched policy.
        results.all? do |result|
          effect = (result.dig("meta", "actions") || {}).values.first
          effect && effect["matchedPolicy"] == "resource.#{result.dig('resource', 'kind')}.v#{@version}"
        end
      end

      private

      def check_resources(principal, resource, action, include_meta: false)
        @http.call("POST", "/api/check/resources",
                   { "requestId" => SecureRandom.uuid, "principal" => principal, "includeMeta" => include_meta,
                     "resources" => [{ "resource" => resource, "actions" => [action] },
                                     { "resource" => resource.merge("kind" => "#{@kind}_explain"),
                                       "actions" => [Cerbos::EXPLAIN_ACTION] }] })["results"] || []
      end

      def reserved_check(attributes, what)
        Cerbos::RESERVED.each do |name|
          raise ArgumentError, "Cerbos: the #{what} attribute \"#{name}\" is for the adapter." if attributes.key?(name)
        end
        attributes
      end

      def principal_of(principal, permission, context)
        attr = reserved_check(principal["attributes"] || {}, "principal").dup
        attr["bd_tenant"] = principal["tenant"] if principal.key?("tenant")
        attr.merge!("bd_permissions" => principal["permissions"] || [], "bd_permission" => permission,
                    "bd_context" => context)
        { "id" => principal["id"], "roles" => (principal["roles"] + [Cerbos::ANY_ROLE]).uniq, "attr" => attr }
      end

      def resource_of(resource)
        attr = reserved_check(resource["attributes"] || {}, "resource").dup
        attr["bd_tenant"] = resource["tenant"] if resource.key?("tenant")
        attr["bd_has_id"] = resource.key?("id")
        { "kind" => @kind, "policyVersion" => @version, "id" => resource["id"] || "-", "attr" => attr }
      end

      # The decision from the Cerbos effect and the names that match (SPEC 11.5).
      def decision_of(allowed, explain)
        first = ->(step) { (explain[step] || []).min }
        deny = first.call("deny")
        unless allowed
          return deny.nil? ? { "allow" => false,
                               "reason" => "NO_MATCH" } : { "allow" => false, "reason" => "DENY",
                                                            "policy" => "rule:#{deny}" }
        end
        raise "Cerbos: the decision and the explain policies do not agree." unless deny.nil?

        ORDER.each do |step, prefix|
          name = first.call(step)
          return { "allow" => true, "reason" => "ALLOW", "policy" => "#{prefix}:#{name}" } unless name.nil?
        end
        raise "Cerbos: the decision and the explain policies do not agree."
      end
    end
  end
end
