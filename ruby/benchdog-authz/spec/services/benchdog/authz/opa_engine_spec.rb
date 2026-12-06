# frozen_string_literal: true

require "securerandom"
require "benchdog/authz/engines/opa"

# The OPA server of the run (bin/services).
module OpaService
  URL = ENV.fetch("BENCHDOG_TEST_OPA_URL") { raise "Set BENCHDOG_TEST_OPA_URL (see bin/services)." }

  module_function

  # Each engine gets its own package, so the runs do not share rules.
  def engine(policy, **)
    defaults = { url: URL, package_name: "benchdog.authz.t#{SecureRandom.uuid.delete('-')}" }
    Benchdog::Authz::OpaEngine.new(policy, **defaults, **)
  end
end

RSpec.describe Benchdog::Authz::OpaEngine do
  let(:principal) { { "id" => "u1", "kind" => "user", "roles" => [], "attributes" => {} } }
  let(:empty) { { "roles" => {}, "rules" => [] } }

  engine_vectors("opa") { |policy| OpaService.engine(policy) }

  it "raises an error when the server does not answer" do
    engine = OpaService.engine(empty, url: "http://127.0.0.1:9")
    expect { engine.check(principal, "read", { "kind" => "x", "attributes" => {} }) }.to raise_error(StandardError)
  end

  it "does not upload the module when upload is false" do
    engine = OpaService.engine(empty, upload: false)
    expect { engine.check(principal, "read", { "kind" => "x", "attributes" => {} }) }.to raise_error(/no decision/)
  end

  it "plans `in` with a list on the resource, and a negated comparison" do
    policy = { "roles" => {}, "rules" => [
      { "name" => "members", "effect" => "allow", "permissions" => ["team.read"],
        "when" => { "in" => [{ "ref" => "principal.id" }, { "ref" => "resource.attributes.members" }] } },
      { "name" => "small", "effect" => "deny", "permissions" => ["team.read"],
        "when" => { "not" => { "gte" => [{ "ref" => "resource.attributes.size" }, 2] } } }
    ] }
    plan = OpaService.engine(policy).plan(principal, "read", "team")
    teams = { "a" => [["u1"], 3], "b" => [["u2"], 3], "c" => [["u1"], 1], "d" => ["u1", 3], "e" => [["u1"], "3"] }
    matches = teams.select do |id, (members, size)|
      Benchdog::Authz.evaluate_plan(plan, { "kind" => "team", "id" => id,
                                            "attributes" => { "members" => members, "size" => size } })
    end
    expect(matches.keys).to eq(["a"])
  end
end
