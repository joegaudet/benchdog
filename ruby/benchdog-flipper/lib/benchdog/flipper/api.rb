# frozen_string_literal: true

require "json"
require "uri"

module Benchdog
  module Flipper
    # The Flipper HTTP API (the routes that Flipper::Adapters::Http calls) on a Benchdog store, as
    # a plain Rack app. Mount one app for each environment, behind your own authentication:
    #
    #   mount Benchdog::Flipper::Api.new(store: store, environment: "production"), at: "/flipper"
    #
    # A flag that Flipper cannot show (variants, rules, prerequisites, a schedule, segments, the
    # kill switch) is not in the feature list, and a read or a write of it gives 422. Tags and the
    # owner do not change an evaluation, so a flag with them shows, and a write keeps them.
    # Each write makes a Benchdog audit entry with the actor "flipper-api".
    class Api
      ACTOR = { "id" => "flipper-api", "name" => "Flipper API" }.freeze
      MORE_INFO = "https://flippercloud.io/docs/api#error-code-reference"
      ERRORS = {
        feature_not_found: [404, 1, "Feature not found."],
        percentage_invalid: [422, 3, "Percentage must be a positive number less than or equal to 100."],
        flipper_id_invalid: [422, 4, "Required parameter flipper_id is missing."],
        name_invalid: [422, 5, "Required parameter name is missing."],
        expression_invalid: [422, 7, "The provided expression was not valid."],
        method_not_allowed: [405, 10, "Request method not allowed."],
        not_flipper: [422, 100, "Flipper cannot show this Benchdog flag."]
      }.freeze
      # The gates in the order of Flipper's Feature#gates: [key, name, Benchdog gate].
      GATES = [%w[boolean boolean boolean], %w[expression expression expression], %w[actors actor actors],
               %w[percentage_of_actors percentage_of_actors percentageOfActors],
               %w[percentage_of_time percentage_of_time percentageOfTime], %w[groups group groups]].freeze

      # An error answer in the format of the flipper-api gem.
      class Halt < StandardError
        attr_reader :error

        def initialize(error)
          super(error.to_s)
          @error = error
        end
      end

      def initialize(store:, environment:)
        @store = store
        @environment = environment
      end

      def call(env)
        request = AdminApi::Request.new(env)
        path = request.path.delete_suffix("/")
        return features(request) if path == "/features"

        key, gate = path.match(%r{\A/features/([^/]+)(?:/([a-z_]+))?\z})&.captures
        raise Halt, :method_not_allowed unless key

        feature(request, URI.decode_uri_component(key), gate)
      rescue Halt => e
        status, code, message = ERRORS.fetch(e.error)
        json({ "code" => code, "message" => message, "more_info" => MORE_INFO }, status)
      end

      private

      def json(body, status = 200) = [status, { "content-type" => "application/json" }, [JSON.generate(body)]]

      def flags = @store.load(@environment)["flags"]

      def shown?(flag) = Mapping.missing(flag.except("tags", "owner")).nil?

      def features(request)
        case request.method
        when "GET"
          keys = request.query["keys"]&.split(",")
          shown = flags.values.select { |f| shown?(f) && (keys.nil? || keys.include?(f["key"])) }
          json({ "features" => shown.map { |f| feature_json(f, request.query["exclude_gate_names"] == "true") } })
        when "POST"
          name = body(request)["name"].to_s
          raise Halt, :name_invalid if name.empty?

          json(feature_json(flags[name] || change(name, "POST /features") { |flag| flag }, false))
        else raise Halt, :method_not_allowed
        end
      end

      def feature(request, key, gate)
        flag = flags[key]
        raise Halt, :not_flipper if flag && !shown?(flag)
        return read_or_remove(request, key, flag) if gate.nil?
        return clear(request, key, flag) if gate == "clear"

        next_gates = gates(request, gate, flag.to_h["gates"].to_h)
        json(feature_json(change(key, "#{request.method} /features/#{key}/#{gate}") do |current|
          current.merge("gates" => next_gates).reject { |k, v| k == "gates" && v.empty? }
        end, false))
      end

      def read_or_remove(request, key, flag)
        case request.method
        when "GET"
          raise Halt, :feature_not_found unless flag

          json(feature_json(flag, request.query["exclude_gate_names"] == "true"))
        when "DELETE"
          write({ "kind" => "deleteFlag", "key" => key }, "DELETE /features/#{key}") if flag
          [204, {}, []]
        else raise Halt, :method_not_allowed
        end
      end

      def clear(request, key, flag)
        raise Halt, :method_not_allowed unless request.method == "DELETE"

        change(key, "DELETE /features/#{key}/clear") { |current| current.except("gates") } if flag
        [204, {}, []]
      end

      # The gates after a Flipper enable (POST) or disable (DELETE) of one gate.
      def gates(request, gate, current)
        enable = request.method == "POST"
        raise Halt, :method_not_allowed unless enable || request.method == "DELETE"
        # Flipper's disable of the boolean gate clears each gate.
        return enable ? current.merge("boolean" => true) : current.slice if gate == "boolean"

        Mapping.open_gates(current.merge(gate_update(gate, body(request), enable, current)))
      end

      def gate_update(gate, params, enable, current)
        case gate
        when "actors" then { "actors" => member(current["actors"], params["flipper_id"], enable, :flipper_id_invalid) }
        when "groups" then { "groups" => member(current["groups"], params["name"], enable, :name_invalid) }
        when "percentage_of_actors" then { "percentageOfActors" => percentage(params, enable) }
        when "percentage_of_time" then { "percentageOfTime" => percentage(params, enable) }
        when "expression" then { "expression" => enable ? expression(params) : nil }
        else raise Halt, :method_not_allowed
        end
      end

      def member(list, value, enable, error)
        raise Halt, error if value.to_s.empty?

        enable ? (list.to_a | [value.to_s]) : list.to_a - [value.to_s]
      end

      def percentage(params, enable)
        return 0 unless enable

        value = Float(params["percentage"].to_s, exception: false)
        raise Halt, :percentage_invalid unless value&.between?(0, 100)

        value == value.floor ? value.to_i : value
      end

      def expression(params)
        unless Validation.expression?(params) && Mapping.missing({ "gates" => { "expression" => params } }).nil?
          raise Halt,
                :expression_invalid
        end

        params
      end

      # Writes the flag that the block makes from the current flag (or a new one), with an audit entry.
      def change(key, route)
        flag = yield(flags[key] || { "key" => key })
        write({ "kind" => "putFlag", "flag" => flag }, route)
        flag
      end

      def write(change, route)
        @store.write(@environment, change, { "actor" => ACTOR, "source" => "api", "reason" => "Flipper API: #{route}" })
      end

      def body(request)
        parsed = JSON.parse(request.env["rack.input"]&.read.to_s.then { |text| text.empty? ? "{}" : text })
        parsed.is_a?(Hash) ? parsed : {}
      rescue JSON::ParserError
        {}
      end

      def feature_json(flag, exclude_names)
        gates = flag["gates"].to_h
        values = GATES.map { |key, name, gate| [key, name, gate_value(gate, gates[gate])] }
        {
          "key" => flag["key"], "state" => state(gates),
          "gates" => values.map do |key, name, value|
            { "key" => key, "value" => value }.merge(exclude_names ? {} : { "name" => name })
          end
        }
      end

      # The value as a Flipper adapter keeps it: "true", a number as text, a list, or nil.
      def gate_value(gate, value)
        case gate
        when "boolean" then value ? "true" : nil
        when "actors", "groups" then value.to_a
        when "expression" then value
        else value&.to_s
        end
      end

      def state(gates)
        return "on" if gates["boolean"] || gates["percentageOfTime"] == 100

        Mapping.open_gates(gates).empty? ? "off" : "conditional"
      end
    end
  end
end
