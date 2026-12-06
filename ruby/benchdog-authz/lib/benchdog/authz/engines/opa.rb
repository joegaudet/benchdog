# frozen_string_literal: true

require "benchdog/authz"
require_relative "http"
require_relative "opa/rego"
require_relative "opa/compile"

module Benchdog
  module Authz
    # The OPA engine adapter, over the OPA HTTP API. The default model (SPEC 11.5) is a Rego
    # package, made from the policy. A check reads `decision`. A plan reads `rows`, and gets the
    # condition of each rule from OPA partial evaluation with `input.resource` unknown (SPEC
    # 11.7). With `upload: true` (the default), the engine puts the module on the server with
    # `PUT /v1/policies` before the first request. Set false when a bundle loads the module
    # (`Opa.rego_module`).
    class OpaEngine
      attr_reader :module_text

      def initialize(policy, url:, package_name: "benchdog.authz", upload: true, headers: {})
        @module_text, @names = Opa.compile_rego(policy, package_name)
        @package_name = package_name
        @path = package_name.tr(".", "/")
        @http = HttpClient.new(url, "OPA", headers)
        @uploaded = !upload
        @lock = Thread::Mutex.new
      end

      def check(principal, action, resource, context = {})
        data("decision", input_of(principal, action, resource["kind"], context).merge("resource" => resource))
      end

      def check_many(principal, checks, context = {})
        checks.map { |c| check(principal, c["action"], c["resource"], context) }
      end

      def plan(principal, action, kind, context = {})
        rows = data("rows", input_of(principal, action, kind, context)).map do |row|
          rule = %w[deny allow].include?(row["step"])
          row.merge("allow" => row["step"] != "deny",
                    "when" => rule ? rule_condition(row["name"], principal, context) : true)
        end
        Authz.plan_from_rows(rows, principal, context)
      end

      private

      def input_of(principal, action, kind, context)
        { "principal" => principal, "action" => action, "kind" => kind, "context" => context }
      end

      def upload
        @lock.synchronize do
          next if @uploaded

          response = @http.send_request("PUT", "/v1/policies/#{@path}", @module_text, "content-type" => "text/plain")
          raise "OPA: the module upload gave #{response.code}: #{response.body}" unless response.is_a?(Net::HTTPSuccess)

          @uploaded = true
        end
      end

      def data(rule, input)
        upload
        got = @http.call("POST", "/v1/data/#{@path}/#{rule}", { "input" => input })
        raise "OPA: no decision from #{@package_name}.#{rule}." unless got.key?("result")

        got["result"]
      end

      def rule_condition(rule, principal, context)
        compiled = @http.call("POST", "/v1/compile",
                              { "query" => "data.#{@package_name}.#{@names.fetch(rule)}",
                                "input" => { "principal" => principal, "context" => context },
                                "unknowns" => ["input.resource"] })
        Opa::Compile.condition(compiled)
      end
    end
  end
end
