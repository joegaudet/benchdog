# frozen_string_literal: true

require "benchdog/authz"
require "active_support"
require "active_support/concern"
require "active_support/current_attributes"

module Benchdog
  module Rails
    # Benchdog Authz in Rails (AUTHZ_PLAN.md A10). Require it in an initializer, next to the
    # benchdog-authz gem in your Gemfile:
    #
    #   require "benchdog/rails/authz"
    #   Benchdog::Rails::Authz.configure do |config|
    #     config.authz = Benchdog::Authz.create(engine: ..., grants: ...)
    #     config.principal = ->(controller) { Benchdog::Rails::Authz::Readers.devise(controller.current_user, roles: ...) }
    #   end
    module Authz
      # Raised by `authorize!` when the request has no principal (401).
      class NotAuthenticated < StandardError; end

      # Raised by `authorize!` when the decision does not allow (403).
      class NotAuthorized < StandardError
        attr_reader :decision

        def initialize(decision)
          @decision = decision
          super("Forbidden: #{decision['reason']}")
        end
      end

      # The configuration: the Authz facade, the principal of a request, and its ABAC context.
      class Config
        attr_accessor :authz, :principal, :context

        def initialize
          @authz = nil
          @principal = ->(_controller) {}
          @context = ->(_controller) { {} }
        end
      end

      # The principal of the current request or job. A job gets it from the request that
      # enqueued it (JobPrincipal).
      class Current < ActiveSupport::CurrentAttributes
        attribute :principal
      end

      module_function

      def config = @config ||= Config.new

      def configure
        yield config
      end

      def authz
        config.authz || raise(ArgumentError, "Benchdog::Rails::Authz: set config.authz first")
      end

      # The relation filtered by a query plan (SPEC 11.7). `fields` names the column of each
      # reference. The SQL keeps the null rules of SPEC 11.3. A plan that cannot be a filter
      # raises Benchdog::Authz::UnsupportedPlanError: then check each record with `can`.
      def where(relation, plan, fields)
        relation.where(Benchdog::Authz::Filter.build(plan, fields, ArelBuilder.new(relation.arel_table)))
      end

      # The JSON body of a 401 or a 403, as the other Benchdog host adapters send it.
      def denied_body(decision = nil)
        return { "error" => "unauthenticated" } unless decision

        { "error" => "forbidden", "reason" => decision["reason"], **decision.slice("policy") }
      end

      # The filter builder of Benchdog::Authz::Filter for Arel.
      class ArelBuilder
        def initialize(table)
          @table = table
        end

        ARL = { "lt" => :lt, "lte" => :lteq, "gt" => :gt, "gte" => :gteq, "eq" => :eq }.freeze

        def always = Arel::Nodes::Grouping.new(Arel::Nodes::SqlLiteral.new("1 = 1"))
        def never = Arel::Nodes::Grouping.new(Arel::Nodes::SqlLiteral.new("1 = 0"))
        def and(parts) = Arel::Nodes::Grouping.new(Arel::Nodes::And.new(parts))
        def or(parts) = Arel::Nodes::Grouping.new(parts.reduce { |a, b| a.or(b) })

        def compare(field, operator, value)
          column = @table[field]
          case operator
          when "null" then column.eq(nil)
          when "not_null" then column.not_eq(nil)
          when "in" then column.in(value)
          when "not_in" then column.not_in(value)
          when "ne" then column.not_eq(value)
          else column.public_send(ARL.fetch(operator), value)
          end
        end
      end

      # Readers for the auth libraries of a Rails app (ADR 0103). Benchdog does not sign users in.
      module Readers
        module_function

        # OmniAuth: the claims of `request.env["omniauth.auth"]` (the raw info of the IdP), with
        # `sub` from `uid`. Give them to Benchdog::Authz::Claims.map.
        def omniauth(auth)
          raw = auth.dig("extra", "raw_info") || {}
          { "sub" => auth["uid"].to_s, **raw.to_h }
        end

        # Devise: a principal from `current_user`. `roles` reads the roles of the user.
        def devise(user, roles:, tenant: nil, attributes: ->(u) { u.respond_to?(:email) ? { "email" => u.email } : {} })
          return nil unless user

          { "id" => user.id.to_s, "kind" => "user", **(tenant ? { "tenant" => tenant } : {}),
            "roles" => roles.call(user), "attributes" => attributes.call(user) }
        end

        # Rodauth: a principal from the signed-in account, or nil.
        def rodauth(rodauth, roles:)
          id = rodauth.account_id
          return nil unless id

          account = rodauth.account || {}
          { "id" => id.to_s, "kind" => "user", "roles" => roles.call(id),
            "attributes" => account[:email] ? { "email" => account[:email] } : {} }
        end
      end

      # ActiveJob: the job keeps the principal of the request that enqueued it, and the job runs
      # with it in Current.principal (decision 5: workers).
      module JobPrincipal
        extend ActiveSupport::Concern

        included do
          attr_accessor :benchdog_principal

          around_perform do |job, block|
            Current.set(principal: job.benchdog_principal) { block.call }
          end
        end

        def initialize(...)
          super
          @benchdog_principal = Current.principal
        end

        def serialize = super.merge("benchdog_principal" => benchdog_principal)

        def deserialize(job_data)
          super
          self.benchdog_principal = job_data["benchdog_principal"]
        end
      end
    end

    # A controller concern for Benchdog Authz: `authorize!`, `can?` and `authz_plan`. A request
    # with no principal gets 401, and a decision that does not allow gets 403.
    module Authorization
      extend ActiveSupport::Concern

      included do
        rescue_from Authz::NotAuthenticated do
          render json: Authz.denied_body, status: :unauthorized
        end
        rescue_from Authz::NotAuthorized do |error|
          render json: Authz.denied_body(error.decision), status: :forbidden
        end
        helper_method :can?, :authz_principal if respond_to?(:helper_method)
      end

      private

      def authz_principal
        return @authz_principal if defined?(@authz_principal)

        @authz_principal = Authz.config.principal.call(self)
        Authz::Current.principal = @authz_principal
      end

      def authz_context = Authz.config.context.call(self)

      def require_principal!
        raise Authz::NotAuthenticated unless authz_principal
      end

      # Raises unless the decision allows. Returns the decision.
      def authorize!(action, resource)
        require_principal!
        decision = Authz.authz.can(authz_principal, action, resource, authz_context)
        raise Authz::NotAuthorized, decision unless decision["allow"]

        decision
      end

      def can?(action, resource)
        principal = authz_principal
        principal ? Authz.authz.can(principal, action, resource, authz_context)["allow"] : false
      end

      # The plan of the resources of a kind that the principal can `action` (for a list).
      def authz_plan(action, kind)
        principal = authz_principal
        principal ? Authz.authz.scope(principal, action, kind, authz_context) : "never"
      end
    end
  end
end
