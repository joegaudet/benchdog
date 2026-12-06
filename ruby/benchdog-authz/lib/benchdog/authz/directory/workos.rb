# frozen_string_literal: true

module Benchdog
  module Authz
    module Directory
      # WorkOS User Management as a directory (decision 12). WorkOS has no user ban: `block`
      # deactivates the organization memberships of the user, and `unblock` reactivates them.
      class Workos
        # `api_key` is the WorkOS API key (`sk_...`).
        def initialize(api_key:, transport: NET_HTTP)
          headers = { "authorization" => "Bearer #{api_key}" }
          @api = Api.new("WorkOS", "https://api.workos.com", transport, -> { headers })
        end

        def list(query: nil, limit: nil, cursor: nil)
          params = { "limit" => limit || 50 } #: Hash[String, untyped]
          params["after"] = cursor if Directory.given?(cursor)
          params["email"] = query if Directory.given?(query)
          page = @api.call("GET", "/user_management/users?#{Directory.query(params)}") || {}
          after = page.dig("list_metadata", "after")
          result = { "users" => (page["data"] || []).map { |u| to_user(u) } } #: Hash[String, untyped]
          result["next"] = after if Directory.given?(after)
          result
        end

        def get(id)
          found = @api.call("GET", "/user_management/users/#{Directory.segment(id)}")
          found && to_user(found)
        end

        # An invite, to an organization when `tenant` is given, with the first role. The name
        # is not used.
        def invite(email:, tenant: nil, roles: nil, **_unused)
          @api.call("POST", "/user_management/invitations",
                    Directory.present("email" => email, "organization_id" => tenant, "role_slug" => roles&.first))
          {}
        end

        def block(id)
          each_membership(id, "deactivate")
        end

        def unblock(id)
          each_membership(id, "reactivate")
        end

        def remove(id)
          @api.call("DELETE", "/user_management/users/#{Directory.segment(id)}")
          nil
        end

        # Sets the role of the membership of the user in the organization `tenant`. A
        # membership has one role.
        def set_idp_roles(id, roles, tenant = nil)
          raise Error, "WorkOS: a role belongs to an organization membership: give the tenant" unless tenant
          raise Error, "WorkOS: a membership has one role" unless roles.size == 1

          membership = memberships(id, tenant).first
          raise Error, "WorkOS: the user is not in the organization #{tenant}" unless membership

          @api.call("PUT", "/user_management/organization_memberships/#{membership['id']}",
                    { "role_slug" => roles.fetch(0) })
          nil
        end

        private

        def memberships(id, organization = nil)
          params = Directory.present("user_id" => id, "organization_id" => organization)
          page = @api.call("GET", "/user_management/organization_memberships?#{Directory.query(params)}")
          none = [] #: Array[json_hash]
          page ? page.fetch("data", none) : none
        end

        def each_membership(id, verb)
          memberships(id).each do |m|
            @api.call("PUT", "/user_management/organization_memberships/#{m['id']}/#{verb}")
          end
          nil
        end

        def to_user(user)
          name = [user["first_name"], user["last_name"]].select { |part| Directory.given?(part) }.join(" ")
          Directory.present("id" => user["id"], "email" => user["email"], "name" => name)
        end
      end
    end
  end
end
