# frozen_string_literal: true

require "json"

module Benchdog
  module Authz
    module Opa
      # The terms of the OPA AST, as the Compile API gives them.
      module Terms
        # The value of `scalar` for a term that is not a scalar.
        NONE = Object.new.freeze
        RESOURCE_PATH = /\A(id|tenant|attributes\.[^.]+)\z/

        module_function

        def unsupported(what)
          UnsupportedPlanError.new("OPA: the plan has #{what}, which a query plan cannot hold.")
        end

        def ref_parts(term)
          term["type"] == "ref" ? term["value"].map { |p| p["value"].to_s } : nil
        end

        def op_name(term)
          ref_parts(term)&.join(".") || ""
        end

        def var?(value)
          value.is_a?(Hash) && value.key?("var")
        end

        # `input.resource...` as a reference of SPEC 11.3.
        def resource_ref(parts)
          input, resource, *rest = parts
          path = rest.join(".")
          if input == "input" && resource == "resource" && RESOURCE_PATH.match?(path)
            return { "ref" => "resource.#{path}" }
          end

          raise unsupported("the reference #{parts.join('.')}")
        end

        def scalar(term)
          return nil if term["type"] == "null"
          return term["value"] if %w[string number boolean].include?(term["type"])

          NONE
        end
      end

      # Translates the result of `POST /v1/compile` (a partial evaluation with an unknown
      # `input.resource`) to a condition of SPEC 11.3. The terms are the OPA AST as JSON.
      class Compile
        include Terms

        BINDERS = %w[eq equal assign].freeze
        ORDER = %w[lt lte gt gte].freeze

        def self.condition(compiled)
          new(compiled).condition
        end

        def initialize(compiled)
          @result = compiled["result"] || {}
          @support = Hash.new { |h, k| h[k] = [] } #: Hash[String, Array[json_hash]]
          (@result["support"] || []).each do |mod|
            pkg = mod["package"]["path"].map { |p| p["value"].to_s }.join(".")
            mod["rules"].each { |rule| @support["#{pkg}.#{rule['head']['name']}"] << rule }
          end
        end

        def condition
          bodies(@result["queries"] || [])
        end

        private

        def bodies(list)
          Condition.combine("or", list.map { |b| body(b) })
        end

        def body(exprs)
          bound = {} #: Hash[String, json]
          binders = bind(exprs, bound)
          guards = [] #: Array[json_hash]
          parts = [] #: Array[json]
          exprs.each_with_index do |e, i|
            next if binders.include?(i)

            c = expr(e, bound, guards)
            parts << (e["negated"] ? Condition.negate(c) : c) unless c.nil?
          end
          guards.each { |g| guard(g, parts) }
          Condition.combine("and", parts)
        end

        # The variables that an expression binds (`x = term`, or a call with an output). Gives
        # the indexes of the binding expressions.
        def bind(exprs, bound)
          binders = [] #: Array[Integer]
          exprs.each_with_index do |e, i|
            out = binding_of(e)
            next unless out

            binders << i if [bind_var(out[0], out[1], bound), bind_var(out[1], out[0], bound)].any?
          end
          binders
        end

        # Binds the variable `var` to the value of `term`. Gives the name of the variable, or nil
        # when it does not bind.
        def bind_var(var, term, bound)
          name = var["value"].to_s
          return nil unless var["type"] == "var" && term["type"] != "var" && !bound.key?(name)

          bound[name] = value(term, bound)
          name
        end

        def binding_of(expr)
          terms = expr["terms"]
          return nil if !terms.is_a?(Array) || expr["negated"]

          f, *args = terms
          name = op_name(f)
          return [args[3], { "type" => "call", "value" => [f, *args[0, 3]] }] if name == "object.get" && args.size == 4

          BINDERS.include?(name) && args.size == 2 ? [args[0], args[1]] : nil
        end

        # A type guard is not needed when a comparison on the same value is in the body: the
        # comparisons of SPEC 11.3 are false for other types.
        def guard(guard, parts)
          return if guarded?(guard, parts)
          raise unsupported("a type test (#{guard['op']})") unless guard["op"] == "is_number" && !var?(guard["x"])

          parts << number_test(guard["x"])
        end

        def guarded?(guard, parts)
          key = JSON.generate(guard["x"])
          parts.any? do |part|
            next false unless part.is_a?(Hash)

            name, args = part.first
            next false unless args.is_a?(Array)
            next name == "in" && JSON.generate(args[1]) == key if guard["op"] == "is_array"

            ORDER.include?(name) && args.any? { |a| JSON.generate(a) == key }
          end
        end

        def number_test(value)
          { "or" => [{ "lt" => [value, 0] }, { "gte" => [value, 0] }] }
        end

        def value(term, bound)
          s = scalar(term)
          return s unless s.equal?(NONE)

          case term["type"]
          when "var" then bound[term["value"].to_s].then { |v| v.nil? ? { "var" => term["value"].to_s } : v }
          when "array" then list(term)
          when "ref" then resource_ref(ref_parts(term) || [])
          when "call" then call_value(term)
          else raise unsupported("the term #{JSON.generate(term)}")
          end
        end

        def list(term)
          items = term["value"].map { |t| scalar(t) }
          raise unsupported("a list that is not of literals") if items.any? { |x| x.equal?(NONE) }

          items
        end

        def call_value(term)
          f, obj, key, default = term["value"]
          parts = ref_parts(obj)
          if op_name(f) == "object.get" && parts && scalar(default).nil? && key["type"] == "string"
            return resource_ref([*parts, key["value"].to_s])
          end

          raise unsupported("the term #{JSON.generate(term)}")
        end

        def expr(expr, bound, guards)
          terms = expr["terms"]
          return support_condition(terms) unless terms.is_a?(Array)

          f, *args = terms
          name = op_name(f)
          case name
          when "eq", "equal", "assign", "object.get" then equality(name, f, args, bound)
          when "neq" then { "ne" => operands(args, bound) }
          when *ORDER then { name => operands(args, bound) }
          when "internal.member_2" then { "in" => operands(args, bound) }
          when "is_number", "is_array" then type_test(name, expr, value(args[0], bound), guards)
          else raise unsupported("the built-in #{name}")
          end
        end

        def support_condition(term)
          return term["value"] if term["type"] == "boolean"

          name = ref_parts(term)&.join(".") || ""
          raise unsupported("the term #{JSON.generate(term)}") unless @support.key?(name)

          bodies(@support.fetch(name).map { |r| r["body"] })
        end

        def operands(args, bound)
          a, b = args.take(2).map { |t| value(t, bound) }
          raise unsupported("a free variable") if var?(a) || var?(b)

          [a, b]
        end

        def equality(name, func, args, bound)
          if name == "object.get"
            out = value(args[3], bound)
            return nil if var?(out)

            return { "eq" => [value({ "type" => "call", "value" => [func, *args[0, 3]] }, bound), out] }
          end
          a, b = args.map { |t| value(t, bound) }
          var?(a) || var?(b) ? nil : { "eq" => [a, b] }
        end

        def type_test(name, expr, value, guards)
          unless expr["negated"]
            guards << { "op" => name, "x" => value }
            return nil
          end
          return number_test(value) if name == "is_number" && !var?(value)

          raise unsupported("a type test (#{name})")
        end
      end
    end
  end
end
