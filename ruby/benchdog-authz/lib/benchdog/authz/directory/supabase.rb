# frozen_string_literal: true

require "time"

module Benchdog
  module Authz
    module Directory
      # The Supabase Auth admin API as a directory (decision 12). The roles and the tenant are
      # in `app_metadata`. The Supabase claim mapper reads them there.
      class Supabase
        # `url` is the project URL, for example `https://abc.supabase.co`. `service_role_key` is
        # the service role key. Keep it on the server.
        def initialize(url:, service_role_key:, transport: NET_HTTP)
          headers = { "apikey" => service_role_key, "authorization" => "Bearer #{service_role_key}" }
          @api = Api.new("Supabase", "#{url.delete_suffix('/')}/auth/v1", transport, -> { headers })
        end

        # The admin API has no search: the filter on the email runs on one page.
        def list(query: nil, limit: nil, cursor: nil)
          limit ||= 50
          page = (cursor || 1).to_i
          none = [] #: Array[json_hash]
          users = (@api.call("GET", "/admin/users?page=#{page}&per_page=#{limit}") || {}).fetch("users", none)
          found = users.select { |u| !Directory.given?(query) || u["email"].to_s.include?(query) }
          result = { "users" => found.map { |u| to_user(u) } } #: Hash[String, untyped]
          result["next"] = (page + 1).to_s if users.size == limit
          result
        end

        def get(id)
          found = @api.call("GET", "/admin/users/#{Directory.segment(id)}")
          found && to_user(found)
        end

        # An invite by email. The tenant and the roles go to `app_metadata`. The name is not
        # used.
        def invite(email:, tenant: nil, roles: nil, **_unused)
          made = @api.call("POST", "/invite", { "email" => email })
          return {} unless made

          metadata = Directory.present("tenant" => tenant, "roles" => roles)
          update(made["id"], { "app_metadata" => metadata }) unless metadata.empty?
          { "id" => made["id"] }
        end

        def block(id)
          update(id, { "ban_duration" => "876000h" })
        end

        def unblock(id)
          update(id, { "ban_duration" => "none" })
        end

        def remove(id)
          @api.call("DELETE", "/admin/users/#{Directory.segment(id)}")
          nil
        end

        def set_idp_roles(id, roles, tenant = nil)
          update(id, { "app_metadata" => Directory.present("tenant" => tenant).merge("roles" => roles) })
        end

        private

        def update(id, body)
          @api.call("PUT", "/admin/users/#{Directory.segment(id)}", body)
          nil
        end

        def to_user(user)
          app = user["app_metadata"] || {}
          until_time = user["banned_until"]
          blocked = Directory.given?(until_time) && Time.parse(until_time) > Time.now
          Directory.present("id" => user["id"], "email" => user["email"], "name" => user.dig("user_metadata", "name"),
                            "blocked" => blocked, "roles" => app["roles"], "tenant" => app["tenant"])
        end
      end
    end
  end
end
