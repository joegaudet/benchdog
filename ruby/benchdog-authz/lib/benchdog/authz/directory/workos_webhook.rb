# frozen_string_literal: true

module Benchdog
  module Authz
    module Directory
      # A route for WorkOS Directory Sync events (decision 12). A user that joins a group in
      # `group_roles` gets the role in the organization of the directory. A user that leaves
      # the group, or that is deleted, loses it. Each change goes to the authz audit log. A
      # request with a bad signature gets 401 and changes nothing. Benchdog does not run a SCIM
      # server.
      #
      # The webhook checks the signature with the workos gem. The gem is not a dependency of
      # benchdog-authz: add `workos` to the Gemfile of the host. The webhook loads it when you
      # make a webhook.
      class WorkosWebhook
        AUDIT = { "actor" => { "id" => "scim:workos" }, "source" => "external", "reason" => "Directory Sync" }.freeze
        JSON_HEADERS = { "content-type" => "application/json" }.freeze

        # Loads the workos gem.
        def self.load_gem
          require "workos"
        rescue LoadError => e
          raise LoadError, "Benchdog Authz: the WorkOS webhook needs the workos gem (#{e.message})."
        end

        # `secret` is the secret of the webhook endpoint in the WorkOS dashboard. `store` is the
        # grant store. `group_roles` maps a directory group name to the Benchdog role that the
        # members of the group get. `subject_of` is a callable that gives the grant subject of
        # a directory user (a hash with "id" and "email"). Default: the directory user id.
        # `workos` is a `WorkOS::Client`. Default: a client with no API key, because the check
        # of a signature needs no key.
        def initialize(secret:, store:, group_roles:, subject_of: nil, workos: nil)
          WorkosWebhook.load_gem
          @webhooks = (workos || ::WorkOS::Client.new).webhooks
          @secret = secret
          @store = store
          @group_roles = group_roles
          @subject_of = subject_of || ->(user) { user.fetch("id") }
        end

        # The Rack interface: it reads the body and the `WorkOS-Signature` header.
        def call(env)
          input = env["rack.input"]
          payload = input ? input.read.to_s : ""
          input&.rewind
          status, body = handle(payload, env["HTTP_WORKOS_SIGNATURE"])
          [status, JSON_HEADERS.dup, [JSON.generate(body)]]
        end

        # Handles one event: the raw body and the `WorkOS-Signature` header. It gives the
        # status and the JSON body of the response.
        def handle(payload, signature)
          begin
            @webhooks.verify_header(payload: payload, sig_header: signature.to_s, secret: @secret)
          rescue ::WorkOS::SignatureVerificationError
            return [401, { "error" => "invalid signature" }]
          end
          apply(JSON.parse(payload))
          [200, { "received" => true }]
        end

        private

        def apply(event)
          data = event["data"] || {}
          tenant = data["organization_id"]
          if event["event"] == "dsync.user.deleted"
            revoke_all(@subject_of.call({ "id" => data["id"] }), tenant) if data["id"]
          else
            member_change(event["event"], data, tenant)
          end
        end

        # A user joins or leaves a group that has a role.
        def member_change(name, data, tenant)
          user = data["user"]
          role = data["group"] && @group_roles[data.dig("group", "name")]
          return unless user && role

          row = grant(@subject_of.call(user), role, tenant)
          @store.grant(row, AUDIT) if name == "dsync.group.user_added"
          @store.revoke(row, AUDIT) if name == "dsync.group.user_removed"
        end

        def revoke_all(subject, tenant)
          @store.grants_for(subject).each { |g| @store.revoke(g, AUDIT) if g["tenant"] == tenant }
        end

        def grant(subject, role, tenant)
          Directory.present("subject" => subject, "role" => role, "tenant" => tenant)
        end
      end
    end
  end
end
