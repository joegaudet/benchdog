# frozen_string_literal: true

require "fileutils"
require "securerandom"
require "benchdog/authz/engines/cerbos"

# The Cerbos server of the run (bin/services).
module CerbosService
  URL = ENV.fetch("BENCHDOG_TEST_CERBOS_URL") { raise "Set BENCHDOG_TEST_CERBOS_URL (see bin/services)." }
  # The Cerbos server reads this directory (scripts/authz-services.sh mounts it).
  DIR = ENV.fetch("BENCHDOG_TEST_CERBOS_POLICIES") do
    File.expand_path("../../../../../../packages/authz-cerbos/policies", __dir__)
  end
  PROBE = { "id" => "probe", "kind" => "user", "roles" => [], "attributes" => {} }.freeze

  module_function

  def files
    @files ||= []
  end

  # Writes the policy for a new resource kind, and waits until Cerbos loads it.
  def deploy(policy)
    kind = "benchdog_t#{SecureRandom.uuid.delete('-')}"
    FileUtils.mkdir_p(DIR)
    Benchdog::Authz::Cerbos.policies(policy, resource_kind: kind).each do |doc|
      path = File.join(DIR, "#{doc.dig('resourcePolicy', 'resource')}.json")
      File.write(path, JSON.pretty_generate(doc))
      files << path
    end
    engine = Benchdog::Authz::CerbosEngine.new(url: URL, resource_kind: kind)
    100.times do
      return engine if engine.loaded?(PROBE)

      sleep 0.2
    end
    raise "Cerbos did not load the policy #{kind}."
  end
end

RSpec.configure do |config|
  config.after(:suite) { FileUtils.rm_f(CerbosService.files) }
end

RSpec.describe Benchdog::Authz::CerbosEngine do
  let(:principal) { { "id" => "u1", "kind" => "user", "roles" => [], "attributes" => {} } }

  engine_vectors("cerbos") { |policy| CerbosService.deploy(policy) }

  it "says that a resource kind with no policy is not loaded" do
    engine = described_class.new(url: CerbosService::URL, resource_kind: "benchdog_none")
    expect(engine.loaded?(principal)).to be(false)
  end

  it "plans a negated comparison on a string as true" do
    small = { "not" => { "lt" => [{ "ref" => "resource.attributes.size" }, 2] } }
    engine = CerbosService.deploy(
      { "roles" => {}, "rules" => [{ "name" => "small", "effect" => "allow", "permissions" => ["team.read"],
                                     "when" => small }] }
    )
    strings = engine.check(principal, "read", { "kind" => "team", "id" => "a", "attributes" => { "size" => "1" } })
    number = engine.check(principal, "read", { "kind" => "team", "id" => "b", "attributes" => { "size" => 1 } })
    expect([strings["allow"], number["allow"]]).to eq([true, false])
  end
end
