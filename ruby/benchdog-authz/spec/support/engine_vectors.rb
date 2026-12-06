# frozen_string_literal: true

# Runs the `decide` and `plan` vectors against an engine, as `engineVectors` in
# @benchdog-ts/authz-tests does. The block gets the policy of the vector file and gives the
# engine. A case that names the engine in `unsupported` must raise an error. With
# `reports_policy: false`, a decision is compared on `allow` and `reason` only (SPEC 11.5).
module EngineVectors
  # One engine for each example group: an engine can be slow to make (a server must load the
  # policy).
  def self.engine(group, policy)
    (@engines ||= {})[group] ||= group.metadata.fetch(:vectors).fetch(:make).call(policy)
  end

  def engine_vectors(engine_name, reports_policy: true, &make)
    options = { engine: engine_name, reports_policy: reports_policy, make: make }
    describe "spec/vectors/authz/decide.json", vectors: options.merge(file: "decide") do
      include Examples

      AuthzVectors.read("decide").fetch("cases").each { |c| it(c.fetch("name")) { expect_decision(c) } }
      it("gives the same decisions in order with check_many") { expect_check_many }
    end

    describe "spec/vectors/authz/plan.json", vectors: options.merge(file: "plan") do
      include Examples

      AuthzVectors.read("plan").fetch("cases").each { |c| it(c.fetch("name")) { expect_plan(c) } }
    end
  end

  # The steps of the examples.
  module Examples
    def options
      self.class.metadata.fetch(:vectors)
    end

    def doc
      AuthzVectors.read(options.fetch(:file))
    end

    def engine
      EngineVectors.engine(self.class, doc.fetch("policy"))
    end

    def unsupported?(vector)
      vector.fetch("unsupported", []).include?(options.fetch(:engine))
    end

    def expect_decision(vector)
      args = vector.values_at("principal", "action", "resource", "context")
      return expect { engine.check(*args) }.to raise_error(StandardError) if unsupported?(vector)

      got = engine.check(*args).except("trace")
      want = vector.fetch("expect")
      return expect(got).to eq(want) if options.fetch(:reports_policy)

      expect(got.slice("allow", "reason")).to eq(want.slice("allow", "reason"))
    end

    def expect_check_many
      cases = doc.fetch("cases").reject { |c| unsupported?(c) || !c.fetch("context").empty? }
      same = cases.select { |c| c.fetch("principal") == cases.first.fetch("principal") }
      checks = same.map { |c| { "action" => c.fetch("action"), "resource" => c.fetch("resource") } }
      got = engine.check_many(same.first.fetch("principal"), checks, {})
      expect(got.map { |d| d["allow"] }).to eq(same.map { |c| c.dig("expect", "allow") })
    end

    def expect_plan(vector)
      args = vector.values_at("principal", "action", "kind", "context")
      return expect { engine.plan(*args) }.to raise_error(Benchdog::Authz::UnsupportedPlanError) if unsupported?(vector)

      plan = engine.plan(*args)
      want = vector.fetch("expect")
      expect(plan.is_a?(String) ? plan : "condition").to eq(want["plan"]) unless want["plan"] == "condition"
      matches = vector.fetch("resources").select { |r| Benchdog::Authz.evaluate_plan(plan, r) }.map { |r| r["id"] }
      expect(matches).to eq(want["matches"])
    end
  end
end
