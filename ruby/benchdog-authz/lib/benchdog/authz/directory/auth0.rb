# frozen_string_literal: true

require "securerandom"

module Benchdog
  module Authz
    module Directory
      # The Auth0 Management API as a directory (decision 12). The adapter gets a Management API
      # token with the client credentials of a machine-to-machine application, and keeps the
      # token until one minute before it expires.
      class Auth0
        # `domain` is the Auth0 domain, for example `acme.us.auth0.com`. `connection` is the
        # database connection for new users, for example `Username-Password-Authentication`.
        # `send_invite` is a callable `(email, link)` that sends the invite link (a password
        # change ticket). Without it, the link is not sent.
        def initialize(domain:, client_id:, client_secret:, connection:, send_invite: nil, transport: NET_HTTP)
          @base = "https://#{domain.delete_prefix('https://').delete_suffix('/')}"
          @credentials = { "grant_type" => "client_credentials", "client_id" => client_id,
                           "client_secret" => client_secret, "audience" => "#{@base}/api/v2/" }
          @connection = connection
          @send_invite = send_invite
          @transport = transport
          @token = nil
          @api = Api.new("Auth0", "#{@base}/api/v2", transport, -> { { "authorization" => "Bearer #{bearer}" } })
        end

        def list(query: nil, limit: nil, cursor: nil)
          limit ||= 50
          page = (cursor || 0).to_i
          params = { "per_page" => limit, "page" => page, "search_engine" => "v3" } #: Hash[String, untyped]
          params["q"] = "email:*#{query}*" if Directory.given?(query)
          users = @api.call("GET", "/users?#{Directory.query(params)}") || []
          result = { "users" => users.map { |u| to_user(u) } } #: Hash[String, untyped]
          result["next"] = (page + 1).to_s if users.size == limit
          result
        end

        def get(id)
          found = @api.call("GET", user_path(id))
          found && to_user(found)
        end

        # Auth0 has no invite for a database user: the adapter makes the user, then a password
        # change ticket. The tenant and the roles are not used.
        def invite(email:, name: nil, **_unused)
          body = Directory.present("email" => email, "connection" => @connection, "name" => name,
                                   "password" => "#{SecureRandom.uuid}Aa1!")
          made = @api.call("POST", "/users", body.merge("email_verified" => false)) or
            raise Error, "Auth0: POST /users gave no user"
          id = made.fetch("user_id")
          ticket = @api.call("POST", "/tickets/password-change", { "user_id" => id })
          @send_invite&.call(email, ticket["ticket"]) if ticket
          { "id" => id }
        end

        def block(id)
          @api.call("PATCH", user_path(id), { "blocked" => true })
          nil
        end

        def unblock(id)
          @api.call("PATCH", user_path(id), { "blocked" => false })
          nil
        end

        def remove(id)
          @api.call("DELETE", user_path(id))
          nil
        end

        # Sets the roles of the user, in an organization when `tenant` is given. The adapter adds
        # the missing roles and removes the others.
        def set_idp_roles(id, roles, tenant = nil)
          ids = role_ids(roles)
          path = "#{user_path(id)}/roles"
          path = "/organizations/#{Directory.segment(tenant)}/members/#{Directory.segment(id)}/roles" if tenant
          current = (@api.call("GET", path) || []).map { |r| r["id"] }
          remove = current - ids
          add = ids - current
          @api.call("DELETE", path, { "roles" => remove }) unless remove.empty?
          @api.call("POST", path, { "roles" => add }) unless add.empty?
          nil
        end

        private

        def role_ids(names)
          all = @api.call("GET", "/roles?per_page=100") || []
          names.map do |name|
            found = all.find { |r| r["name"] == name } or raise Error, "Auth0: no role \"#{name}\""
            found["id"]
          end
        end

        def bearer
          token = @token
          return token[0] if token && token[1] > Time.now.to_f

          status, text = @transport.call("POST", "#{@base}/oauth/token", { "content-type" => "application/json" },
                                         JSON.generate(@credentials))
          raise Error, "Auth0: the token request gave #{status}" unless (200..299).cover?(status)

          data = JSON.parse(text.to_s)
          @token = [data.fetch("access_token"), Time.now.to_f + data.fetch("expires_in") - 60]
          data.fetch("access_token")
        end

        def user_path(id) = "/users/#{Directory.segment(id)}"

        def to_user(user)
          Directory.present("id" => user["user_id"], "email" => user["email"], "name" => user["name"],
                            "blocked" => user["blocked"])
        end
      end
    end
  end
end
