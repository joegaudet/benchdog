# frozen_string_literal: true

module Benchdog
  module Authz
    module Directory
      # Firebase Authentication as a directory (decision 12). There is no official Ruby Admin
      # SDK, so the adapter uses the Identity Toolkit REST API, with the same calls as the
      # Admin SDK. The roles are the `roles` custom claim. The Firebase claim mapper reads it.
      class Firebase
        BASE = "https://identitytoolkit.googleapis.com/v1/projects"

        # `project_id` is the Firebase project. `access_token` is a callable that gives an
        # OAuth 2 access token of a service account, for example from the googleauth gem.
        # `tenant_id` is the Identity Platform tenant for all the calls. With `tenants: true`,
        # the `tenant` of `invite` and `set_idp_roles` is an Identity Platform tenant (as
        # `authForTenant` in TypeScript). Without it, the adapter does not use that tenant.
        # `send_invite` is a callable `(email, link)` that sends the invite link (a password
        # reset link). Without it, the link is not sent.
        def initialize(project_id:, access_token:, tenant_id: nil, tenants: false, send_invite: nil,
                       transport: NET_HTTP)
          @project = "#{BASE}/#{Directory.segment(project_id)}"
          @headers = -> { { "authorization" => "Bearer #{access_token.call}" } }
          @transport = transport
          @tenants = tenants
          @send_invite = send_invite
          @api = api_for(tenant_id)
        end

        # The filter on the email runs on one page.
        def list(query: nil, limit: nil, cursor: nil)
          params = { "maxResults" => limit || 50 } #: Hash[String, untyped]
          params["nextPageToken"] = cursor if Directory.given?(cursor)
          page = @api.call("GET", "/accounts:batchGet?#{Directory.query(params)}") || {}
          none = [] #: Array[json_hash]
          users = page.fetch("users", none).select { |u| !Directory.given?(query) || u["email"].to_s.include?(query) }
          result = { "users" => users.map { |u| to_user(u) } } #: Hash[String, untyped]
          result["next"] = page["nextPageToken"] if page["nextPageToken"]
          result
        end

        def get(id)
          found = lookup(@api, id)
          found && to_user(found)
        end

        # Makes the user, sets the roles, and makes a password reset link for the invite.
        def invite(email:, name: nil, tenant: nil, roles: nil)
          api = api_of(tenant)
          made = api.call("POST", "/accounts", Directory.present("email" => email, "displayName" => name)) or
            raise Error, "Firebase: POST /accounts gave no user"
          id = made.fetch("localId")
          update(api, id, { "customAttributes" => JSON.generate({ "roles" => roles }) }) if roles
          link = api.call("POST", "/accounts:sendOobCode",
                          { "requestType" => "PASSWORD_RESET", "email" => email, "returnOobLink" => true })
          @send_invite&.call(email, link.fetch("oobLink")) if link
          { "id" => id }
        end

        def block(id)
          update(@api, id, { "disableUser" => true })
        end

        def unblock(id)
          update(@api, id, { "disableUser" => false })
        end

        def remove(id)
          @api.call("POST", "/accounts:delete", { "localId" => id })
          nil
        end

        # Sets the `roles` custom claim. The other custom claims stay.
        def set_idp_roles(id, roles, tenant = nil)
          api = api_of(tenant)
          current = claims(lookup(api, id))
          update(api, id, { "customAttributes" => JSON.generate(current.merge("roles" => roles)) })
        end

        private

        def api_for(tenant)
          path = tenant ? "#{@project}/tenants/#{Directory.segment(tenant)}" : @project
          Api.new("Firebase", path, @transport, @headers)
        end

        def api_of(tenant)
          @tenants && tenant ? api_for(tenant) : @api
        end

        def lookup(api, id)
          found = api.call("POST", "/accounts:lookup", { "localId" => [id] })
          found&.fetch("users", nil)&.first
        end

        def update(api, id, body)
          api.call("POST", "/accounts:update", { "localId" => id }.merge(body))
          nil
        end

        # The custom claims of a user: a JSON object in the text of `customAttributes`.
        def claims(user)
          parsed = JSON.parse(user&.fetch("customAttributes", nil) || "{}")
          parsed.is_a?(Hash) ? parsed : {}
        end

        def to_user(user)
          roles = claims(user)["roles"]
          Directory.present("id" => user["localId"], "email" => user["email"], "name" => user["displayName"],
                            "blocked" => user["disabled"] == true,
                            "roles" => roles.is_a?(Array) ? roles.grep(String) : nil, "tenant" => user["tenantId"])
        end
      end
    end
  end
end
