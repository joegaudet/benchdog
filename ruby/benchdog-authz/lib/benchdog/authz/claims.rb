# frozen_string_literal: true

module Benchdog
  module Authz
    # The claim mappers (SPEC 11.8): token claims to a principal, for each IdP in
    # spec/vectors/authz/claims.json. The gem does not check tokens: the host's library
    # (OmniAuth, Devise, the jwt gem) does that first (ADR 0103).
    module Claims
      COMMON = %w[email groups amr acr aal].freeze

      module_function

      # Reads a claim by a dot path. A claim name with dots is read first as one name.
      def read_path(claims, path)
        return claims[path] if claims.key?(path)

        value = claims # : untyped
        path.split(".").each { |part| value = value.is_a?(Hash) ? value[part] : nil }
        value
      end

      def strings(value)
        value.is_a?(Array) ? value.grep(String) : []
      end

      def colon_to_dot(text)
        text.tr(":", ".")
      end

      # The scopes that name a permission ("invoice:read") as permissions ("invoice.read").
      def scope_permissions(scope)
        return [] unless scope.is_a?(String)

        scope.split(/\s+/).select { |s| s.include?(":") }.map { |s| colon_to_dot(s) }
      end

      def common_attributes(claims)
        COMMON.reject { |name| claims[name].nil? }.to_h { |name| [name, claims[name]] }
      end

      def service?(claims)
        claims["gty"] == "client-credentials" || claims["idtyp"] == "app"
      end

      def principal(claims, tenant:, roles:, permissions:, attributes:)
        sub = claims["sub"]
        raise ArgumentError, "The token has no subject (sub)." unless sub.is_a?(String) && !sub.empty?

        { "id" => sub, "kind" => service?(claims) ? "service" : "user",
          **(tenant.is_a?(String) ? { "tenant" => tenant } : {}),
          "roles" => roles, "permissions" => permissions, "attributes" => attributes }
      end

      # Maps the claims of a token for an IdP: oidc, auth0, clerk, workos, supabase, firebase.
      def map(idp, claims, config = {})
        send(:"map_#{idp}", claims, config)
      end

      def map_oidc(claims, config)
        attributes = common_attributes(claims).except("groups")
        groups = read_path(claims, config.fetch("groupsClaim", "groups"))
        attributes["groups"] = groups unless groups.nil?
        principal(claims, tenant: config["tenantClaim"] && read_path(claims, config["tenantClaim"]),
                          roles: config["rolesClaim"] ? strings(read_path(claims, config["rolesClaim"])) : [],
                          permissions: service?(claims) ? scope_permissions(claims["scope"] || claims["scp"]) : [],
                          attributes: attributes)
      end

      def map_auth0(claims, config)
        service = service?(claims)
        roles = strings(service ? nil : read_path(claims, config.fetch("rolesClaim", "https://benchdog.dev/roles")))
        permissions = if service
                        scope_permissions(claims["scope"])
                      else
                        strings(claims["permissions"]).map do |p|
                          colon_to_dot(p)
                        end
                      end
        principal(claims, tenant: claims["org_id"], roles: roles, permissions: permissions,
                          attributes: common_attributes(claims))
      end

      def map_clerk(claims, _config)
        if claims["v"] == 2
          org = claims["o"].is_a?(Hash) ? claims["o"] : {} # : Hash[String, untyped]
          return principal(claims, tenant: org["id"], roles: org["rol"].is_a?(String) ? [org["rol"]] : [],
                                   permissions: [], attributes: common_attributes(claims))
        end
        role = claims["org_role"]
        principal(claims, tenant: claims["org_id"],
                          roles: role.is_a?(String) ? [role.delete_prefix("org:")] : [],
                          permissions: strings(claims["org_permissions"]).map do |p|
                            colon_to_dot(p.delete_prefix("org:"))
                          end,
                          attributes: common_attributes(claims))
      end

      def map_workos(claims, _config)
        roles = if claims["roles"].is_a?(Array) then strings(claims["roles"])
                elsif claims["role"].is_a?(String) then [claims["role"]]
                else strings(nil)
                end
        principal(claims, tenant: claims["org_id"], roles: roles,
                          permissions: strings(claims["permissions"]).map { |p| colon_to_dot(p) },
                          attributes: common_attributes(claims))
      end

      def map_supabase(claims, _config)
        app = claims["app_metadata"].is_a?(Hash) ? claims["app_metadata"] : {} # : Hash[String, untyped]
        attributes = common_attributes(claims)
        if claims["amr"].is_a?(Array)
          attributes["amr"] = claims["amr"].filter_map { |a| a["method"] if a.is_a?(Hash) && a["method"].is_a?(String) }
        end
        principal(claims, tenant: app["tenant"], roles: strings(app["roles"]), permissions: [], attributes: attributes)
      end

      def map_firebase(claims, _config)
        firebase = claims["firebase"].is_a?(Hash) ? claims["firebase"] : {} # : Hash[String, untyped]
        attributes = common_attributes(claims)
        provider = firebase["sign_in_provider"]
        attributes["amr"] = [provider] if provider.is_a?(String)
        principal(claims, tenant: firebase["tenant"], roles: strings(claims["roles"]), permissions: [],
                          attributes: attributes)
      end
    end
  end
end
