# frozen_string_literal: true

module Benchdog
  module Authz
    module Directory
      # The Clerk Backend API as a directory (decision 12). The roles are organization roles.
      class Clerk
        # `secret_key` is the secret key of the Clerk instance (`sk_...`).
        def initialize(secret_key:, transport: NET_HTTP)
          headers = { "authorization" => "Bearer #{secret_key}" }
          @api = Api.new("Clerk", "https://api.clerk.com/v1", transport, -> { headers })
        end

        # Clerk role keys have the `org:` prefix. The claim mapper removes it.
        def self.role_key(role) = role.start_with?("org:") ? role : "org:#{role}"

        def list(query: nil, limit: nil, cursor: nil)
          limit ||= 50
          offset = (cursor || 0).to_i
          params = { "limit" => limit, "offset" => offset } #: Hash[String, untyped]
          params["query"] = query if Directory.given?(query)
          users = @api.call("GET", "/users?#{Directory.query(params)}") || []
          result = { "users" => users.map { |u| to_user(u) } } #: Hash[String, untyped]
          result["next"] = (offset + limit).to_s if users.size == limit
          result
        end

        def get(id)
          found = @api.call("GET", "/users/#{Directory.segment(id)}")
          found && to_user(found)
        end

        # An invite to the app, or to an organization when `tenant` is given. The organization
        # invite has the first role (default `member`). The name is not used.
        def invite(email:, tenant: nil, roles: nil, **_unused)
          if tenant
            @api.call("POST", "/organizations/#{Directory.segment(tenant)}/invitations",
                      { "email_address" => email, "role" => Clerk.role_key(roles&.first || "member") })
          else
            @api.call("POST", "/invitations", { "email_address" => email })
          end
          {}
        end

        def block(id)
          @api.call("POST", "/users/#{Directory.segment(id)}/ban")
          nil
        end

        def unblock(id)
          @api.call("POST", "/users/#{Directory.segment(id)}/unban")
          nil
        end

        def remove(id)
          @api.call("DELETE", "/users/#{Directory.segment(id)}")
          nil
        end

        # Sets the role of the membership of the user in the organization `tenant`. A
        # membership has one role.
        def set_idp_roles(id, roles, tenant = nil)
          raise Error, "Clerk: a role belongs to an organization: give the tenant" unless tenant
          raise Error, "Clerk: a membership has one role" unless roles.size == 1

          @api.call("PATCH", "/organizations/#{Directory.segment(tenant)}/memberships/#{Directory.segment(id)}",
                    { "role" => Clerk.role_key(roles.fetch(0)) })
          nil
        end

        private

        def to_user(user)
          email = (user["email_addresses"] || []).find { |e| e["id"] == user["primary_email_address_id"] }
          name = [user["first_name"], user["last_name"]].select { |part| Directory.given?(part) }.join(" ")
          Directory.present("id" => user["id"], "email" => email&.fetch("email_address"), "name" => name,
                            "blocked" => user["banned"])
        end
      end
    end
  end
end
