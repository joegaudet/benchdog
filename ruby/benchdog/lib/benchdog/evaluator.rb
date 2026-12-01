# frozen_string_literal: true

require "time"

# The Benchdog core.
module Benchdog
  # The result of one evaluation (SPEC section 5.2).
  class Result
    attr_reader :value, :variation, :reason, :gate, :rule_id, :error_code

    # `decision` has :variation, :reason and :gate, and can have :rule_id and :error_code.
    def initialize(value, decision)
      @value = value
      @variation = decision[:variation]
      @reason = decision.fetch(:reason)
      @gate = decision[:gate]
      @rule_id = decision[:rule_id]
      @error_code = decision[:error_code]
    end

    def self.error(default, code)
      new(default, { variation: nil, reason: "ERROR", gate: nil, error_code: code })
    end

    # The result as the vectors show it, with camelCase keys.
    def to_h
      h = { "value" => value, "variation" => variation, "reason" => reason, "gate" => gate }
      h["ruleId"] = rule_id if rule_id
      h["errorCode"] = error_code if error_code
      h
    end
  end

  BOOLEAN_VARIATIONS = [{ "key" => "off", "value" => false }, { "key" => "on", "value" => true }].freeze

  # Raised inside an evaluation when a flag serves a variation that it does not have.
  class InvalidFlag < StandardError; end

  # Evaluates one flag (SPEC section 5). It never raises: a problem gives the default value.
  # `flag_set` and `context` use string keys, as JSON.parse gives them. Options: `expected_type`,
  # `groups` (name => callable on the actor), `clock` and `random` (callables).
  def self.evaluate(flag_set, key, context, default, options = {})
    flag = flag_set["flags"].to_h[key]
    error = check(flag, options[:expected_type])
    return Result.error(default, error) if error

    decision = Evaluator.new(flag_set, context, options).inner(flag, [key])
    Result.new(variation_value(flag, decision[:variation]), decision)
  rescue InvalidFlag
    Result.error(default, "INVALID_FLAG")
  end

  def self.check(flag, expected_type)
    return "FLAG_NOT_FOUND" unless flag

    "TYPE_MISMATCH" if expected_type && expected_type != flag.fetch("type", "boolean")
  end

  def self.variation_value(flag, key)
    (flag["variations"] || BOOLEAN_VARIATIONS).find { |v| v["key"] == key }["value"]
  end

  # One evaluation run: the flag set, the actor, the time and the groups.
  class Evaluator
    STEPS = %i[kill_switch prerequisites boolean_gate actor_gate group_gate expression_gate rules
               percentage_of_actors percentage_of_time].freeze

    def initialize(flag_set, context, options)
      @set = flag_set
      @actor = context["actor"]
      @now = start_time(context, options[:clock])
      @random = context.fetch("random") { (options[:random] || -> { Kernel.rand }).call }
      # With `memberOf` in the context, only that list counts (SPEC section 5.5).
      member_of = context["memberOf"]
      @groups = member_of ? member_of.to_h { |g| [g, ->(_) { true }] } : options[:groups].to_h
    end

    def inner(flag, visiting)
      flag = Benchdog.apply_schedule(flag, @now)
      @flag = flag
      @visiting = visiting
      STEPS.each do |step|
        decision = send(step)
        return decision if decision
      end
      fallthrough
    end

    private

    def start_time(context, clock)
      return Time.iso8601(context["now"]).to_r if context["now"]

      (clock || -> { Time.now.to_r }).call
    end

    def gates = @flag["gates"].to_h
    def off = @flag.fetch("offVariation", "off")
    def on = @flag.fetch("onVariation", "on")

    def decide(variation, reason, gate, rule_id = nil)
      keys = (@flag["variations"] || BOOLEAN_VARIATIONS).map { |v| v["key"] }
      raise InvalidFlag unless keys.include?(variation)

      { variation: variation, reason: reason, gate: gate, rule_id: rule_id }
    end

    def truthy?(expression)
      scope = Expression::Scope.new(@flag["key"], @actor, @now, @set["segments"].to_h)
      Expression.truthy?(Expression.evaluate(expression, scope))
    end

    def kill_switch
      decide(off, "DISABLED", "disabled") if @flag["enabled"] == false
    end

    def prerequisites
      failed = @flag["prerequisites"].to_a.any? { |pre| !met?(pre) }
      decide(off, "PREREQUISITE_FAILED", "prerequisite") if failed
    end

    def met?(pre)
      other = @set["flags"].to_h[pre["flag"]]
      return false if other.nil? || @visiting.include?(pre["flag"])

      flag = @flag
      visiting = @visiting
      result = inner(other, visiting + [pre["flag"]])
      @flag = flag
      @visiting = visiting
      result[:variation] == pre["variation"]
    end

    def boolean_gate
      decide(on, "STATIC", "boolean") if gates["boolean"] == true
    end

    def actor_gate
      actor = @actor
      decide(on, "TARGETING_MATCH", "actor") if actor && gates["actors"].to_a.include?(actor["id"])
    end

    def group_gate
      actor = @actor
      return unless actor && gates["groups"].to_a.any? { |g| @groups[g]&.call(actor) == true }

      decide(on, "TARGETING_MATCH", "group")
    end

    def expression_gate
      decide(on, "TARGETING_MATCH", "expression") if !gates["expression"].nil? && truthy?(gates["expression"])
    end

    def rules
      rule = @flag["rules"].to_a.find { |r| truthy?(r["expression"]) }
      serve(rule["serve"], "rule", rule["id"]) if rule
    end

    def percentage_of_actors
      actor = @actor
      return unless actor
      return unless Benchdog.bucket("#{@flag['key']}#{actor['id']}") < gates.fetch("percentageOfActors", 0) * 1000

      decide(on, "SPLIT", "percentageOfActors")
    end

    def percentage_of_time
      decide(on, "SPLIT", "percentageOfTime") if @random < gates.fetch("percentageOfTime", 0) / 100.0
    end

    def fallthrough
      serve(@flag.fetch("fallthrough", { "variation" => off }), "fallthrough", nil)
    end

    def serve(target, gate, rule_id)
      if target.key?("variation")
        return decide(target["variation"], gate == "rule" ? "TARGETING_MATCH" : "DEFAULT", gate, rule_id)
      end

      actor = @actor
      return decide(off, "DEFAULT", gate, rule_id) unless actor

      decide(rollout(target["rollout"], rule_id || "variant", actor), "SPLIT", gate, rule_id)
    end

    # The variation of the first rollout band that holds the actor's bucket (SPEC section 7.2).
    def rollout(items, salt, actor)
      b = Benchdog.bucket("#{@flag['key']}:#{salt}#{actor['id']}")
      sum = 0
      found = items.find { |item| b < (sum += item["weight"] * 1000) }
      (found || items.last)["variation"]
    end
  end
end
