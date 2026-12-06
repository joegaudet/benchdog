# frozen_string_literal: true

require "uri"
require "benchdog/authz"
require_relative "http"
require_relative "openfga/model"

module Benchdog
  module Authz
    # The OpenFGA client and the sync.
    module OpenFga
      # The OpenFGA write limit for one request.
      BATCH = 100
      POLICY_OBJECT = /\A(role|rule|permission):/

      module_function

      def client(url, token)
        HttpClient.new(url, "OpenFGA", token ? { "authorization" => "Bearer #{token}" } : {})
      end

      def store_path(store_id)
        "/stores/#{URI.encode_www_form_component(store_id)}"
      end

      def tuple_key(tuple)
        "#{tuple['user']}|#{tuple['relation']}|#{tuple['object']}|#{tuple.dig('condition', 'name')}"
      end

      # The sync: writes the default model of the policy, and makes the policy tuples in the
      # store equal to the tuples of the model. It deletes the old policy tuples (on `role`,
      # `rule` and `permission` objects). Gives the new model id and the counts.
      def sync(policy, url:, store_id:, token: nil)
        model, tuples = model(policy)
        http = client(url, token)
        model_id = http.call("POST", "#{store_path(store_id)}/authorization-models", model)["authorization_model_id"]
        existing = read_policy_tuples(http, store_path(store_id))
        want = tuples.to_set { |t| tuple_key(t) }
        have = existing.to_set { |t| tuple_key(t) }
        deletes = existing.reject { |t| want.include?(tuple_key(t)) }.map { |t| t.slice("user", "relation", "object") }
        writes = tuples.reject { |t| have.include?(tuple_key(t)) }
        write(http, store_path(store_id), model_id, "deletes", deletes)
        write(http, store_path(store_id), model_id, "writes", writes)
        { "model_id" => model_id, "written" => writes.size, "deleted" => deletes.size }
      end

      # Writes or deletes tuples, in batches.
      def write(http, store, model_id, operation, tuples)
        tuples.each_slice(BATCH) do |batch|
          http.call("POST", "#{store}/write",
                    { "authorization_model_id" => model_id, operation => { "tuple_keys" => batch } })
        end
      end

      def read_policy_tuples(http, store)
        existing = [] #: Array[json_hash]
        token = nil #: String?
        loop do
          page = http.call("POST", "#{store}/read",
                           { "page_size" => 100, **(token ? { "continuation_token" => token } : {}) })
          existing.concat((page["tuples"] || []).filter_map { |entry| policy_tuple(entry["key"]) })
          next_token = page["continuation_token"].to_s
          break if next_token.empty?

          token = next_token
        end
        existing
      end

      # A tuple key of the store, when it is a policy tuple.
      def policy_tuple(key)
        return nil unless POLICY_OBJECT.match?(key["object"])

        tuple = key.slice("user", "relation", "object")
        tuple["condition"] = { "name" => key["condition"]["name"] } if key["condition"]
        tuple
      end
    end

    # The OpenFGA engine adapter, over the OpenFGA HTTP API. The core gives the effective roles
    # (ADR 0104), so the roles and the direct permissions of the principal are contextual
    # tuples. The engine cannot report the rule that decided, so a decision has no `policy`
    # (SPEC 11.5 allows this).
    class OpenFgaEngine
      def initialize(url:, store_id:, model_id:, token: nil)
        @http = OpenFga.client(url, token)
        @store = OpenFga.store_path(store_id)
        @model_id = model_id
      end

      def check(principal, action, resource, context = {})
        permission = "#{resource['kind']}.#{action}"
        facts = facts(principal, resource, context)
        return { "allow" => false, "reason" => "DENY" } if has?("check_denied", principal, permission, facts)

        if has?("check_granted", principal, permission, facts)
          { "allow" => true, "reason" => "ALLOW" }
        else
          { "allow" => false, "reason" => "NO_MATCH" }
        end
      end

      def check_many(principal, checks, context = {})
        checks.map { |c| check(principal, c["action"], c["resource"], context) }
      end

      # OpenFGA has no partial evaluation, and ListObjects gives only ids. The plan uses the
      # rules that do not read the resource. When a rule that reads the resource can change the
      # result, the plan cannot hold it (SPEC 11.7).
      def plan(principal, action, kind, context = {})
        permission = "#{kind}.#{action}"
        facts = facts(principal, { "attributes" => OpenFga.empty }, context)
        denied, granted, granted_by_resource, denied_by_resource =
          %w[denied granted granted_r_any denied_r_any].map { |r| has?(r, principal, permission, facts) }
        return "never" if denied || (!granted && !granted_by_resource)
        return "always" if granted && !denied_by_resource

        raise UnsupportedPlanError, "OpenFGA: the plan for #{permission} depends on resource attributes."
      end

      private

      def user_of(principal)
        "user:#{OpenFga.object_id_of(principal['id'])}"
      end

      def contextual(principal, permission)
        user = user_of(principal)
        roles = principal["roles"].map do |r|
          { "user" => user, "relation" => "assignee", "object" => "role:#{OpenFga.object_id_of(r)}" }
        end
        permissions = (principal["permissions"] || []).map do |x|
          { "user" => user, "relation" => "granted", "object" => OpenFga.permission_object(x) }
        end
        roles + permissions + OpenFga.pattern_chain(permission)
      end

      # The request context of the CEL conditions.
      def facts(principal, resource, context)
        { "principal" => { "id" => principal["id"], **principal.slice("tenant"),
                           "attributes" => principal["attributes"] },
          "resource" => { **resource.slice("id", "tenant"), "attributes" => resource["attributes"] },
          "context" => context }
      end

      def has?(relation, principal, permission, context)
        body = { "tuple_key" => { "user" => user_of(principal), "relation" => relation,
                                  "object" => OpenFga.permission_object(permission) },
                 "contextual_tuples" => { "tuple_keys" => contextual(principal, permission) },
                 "authorization_model_id" => @model_id, "context" => context }
        @http.call("POST", "#{@store}/check", body)["allowed"] == true
      end
    end
  end
end
