# frozen_string_literal: true

module Benchdog
  # The grant merge (SPEC 11.4).
  module Authz
    module_function

    # True when a grant is in scope for a target ({"tenant", "resource" => {"kind", "id"}}).
    def in_scope?(grant, target)
      if grant["resource"]
        r = target["resource"]
        return false unless r && r["id"]

        return grant["resource"]["kind"] == r["kind"] && grant["resource"]["id"] == r["id"] &&
               (grant["tenant"].nil? || grant["tenant"] == target["tenant"])
      end
      grant["tenant"].nil? || grant["tenant"] == target["tenant"]
    end

    # Claim roles become grants in the tenant of the principal.
    def claim_grants(principal, roles)
      roles.map do |role|
        { "subject" => principal["id"], "role" => role,
          **(principal["tenant"] ? { "tenant" => principal["tenant"] } : {}) }
      end
    end

    # The effective roles for a target, in sorted order. Deny wins.
    def effective_roles(principal, claim_roles, grants, target)
      allowed = [] # : Array[String]
      denied = [] # : Array[String]
      (claim_grants(principal, claim_roles) + grants).each do |g|
        next unless g["subject"] == principal["id"] && in_scope?(g, target)

        (g["effect"] == "deny" ? denied : allowed) << g["role"]
      end
      (allowed.uniq - denied).sort
    end
  end
end
