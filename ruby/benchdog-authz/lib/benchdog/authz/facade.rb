# frozen_string_literal: true

module Benchdog
  # The host-facing API of Authz.
  module Authz
    ERROR = { "allow" => false, "reason" => "ERROR" }.freeze

    # The host-facing API: the merge, the checks, the plans and the decision hook (SPEC 11.4 to
    # 11.7). A failure never gives allow: true.
    class Facade
      TENANT = { "ref" => "resource.tenant" }.freeze

      def initialize(engine:, grants: nil, on_decision: nil)
        @engine = engine
        @store = grants
        @on_decision = on_decision
      end

      def can(principal, action, resource, context = {})
        decision = begin
          @engine.check(with_roles(principal, grants_of(principal), target_of(principal, resource)),
                        action, resource, context)
        rescue StandardError
          ERROR
        end
        report(principal, action, resource, context, decision)
      end

      def can_many(principal, checks, context = {})
        checks.map { |c| can(principal, c["action"], c["resource"], context) }
      end

      # The principal with its effective roles for a target.
      def principal_for(principal, target)
        with_roles(principal, grants_of(principal), target)
      end

      # The resources of a kind that `can` allows, as a plan (SPEC 11.7).
      def scope(principal, action, kind, context = {})
        grants = grants_of(principal)
        ids = grants.filter_map { |g| g["resource"]["id"] if g["resource"] && g["resource"]["kind"] == kind }.uniq.sort
        parts = ids.map do |id|
          Condition.combine("and", [{ "eq" => [{ "ref" => "resource.id" }, id] },
                                    by_tenant(principal, grants, action, kind, context,
                                              { "kind" => kind, "id" => id })])
        end
        rest = ids.empty? || Condition.negate({ "in" => [{ "ref" => "resource.id" }, ids] })
        parts << Condition.combine("and", [rest, by_tenant(principal, grants, action, kind, context, nil)])
        Authz.to_plan(Condition.combine("or", parts))
      end

      private

      def grants_of(principal)
        @store ? @store.grants_for(principal["id"]) : []
      end

      def with_roles(principal, grants, target)
        principal.merge("roles" => Authz.effective_roles(principal, principal.fetch("roles", []), grants, target))
      end

      def target_of(principal, resource)
        tenant = resource["tenant"] || principal["tenant"]
        { **(tenant ? { "tenant" => tenant } : {}),
          "resource" => { "kind" => resource["kind"], **(resource["id"] ? { "id" => resource["id"] } : {}) } }
      end

      def report(principal, action, resource, context, decision)
        @on_decision&.call({ "principal" => principal, "action" => action, "resource" => resource,
                             "context" => context, "decision" => decision })
        decision
      end

      def plan_with(principal, grants, action, kind, context, target)
        plan = @engine.plan(with_roles(principal, grants, target), action, kind, context)
        return true if plan == "always"
        return false if plan == "never"

        plan["condition"]
      end

      def in_tenant(principal, tenant)
        return { "eq" => [TENANT, tenant] } unless tenant == principal["tenant"]

        Condition.combine("or", [{ "eq" => [TENANT, nil] }, *(tenant.nil? ? [] : [{ "eq" => [TENANT, tenant] }])])
      end

      # Each tenant that a grant names (and the principal's tenant) gets its own branch. In any
      # other tenant, only the global grants apply.
      def by_tenant(principal, grants, action, kind, context, resource)
        r = resource ? { "resource" => resource } : {} # : Hash[String, untyped]
        tenants = ([principal["tenant"]] + grants.map { |g| g["tenant"] }).compact.uniq.sort
        named = tenants + (principal["tenant"].nil? ? [nil] : [])
        parts = named.map do |t|
          Condition.combine("and", [in_tenant(principal, t),
                                    plan_with(principal, grants, action, kind, context,
                                              { **(t ? { "tenant" => t } : {}), **r })])
        end
        elsewhere = Condition.negate(Condition.combine("or", named.map { |t| in_tenant(principal, t) }))
        parts << Condition.combine("and", [elsewhere, plan_with(principal, grants, action, kind, context,
                                                                { "tenant" => "\u0000none", **r })])
        Condition.combine("or", parts)
      end
    end

    module_function

    # Makes the host-facing API (`can`, `can_many`, `scope`, `principal_for`).
    def create(engine:, grants: nil, on_decision: nil)
      Facade.new(engine: engine, grants: grants, on_decision: on_decision)
    end
  end
end
