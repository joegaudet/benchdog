# frozen_string_literal: true

require "json"
require "benchdog/authz"

# Reads the shared vectors in spec/vectors/authz at the repo root.
module AuthzVectors
  DIR = File.expand_path("../../../spec", __dir__)

  module_function

  def read(name)
    JSON.parse(File.read(File.join(DIR, "vectors/authz/#{name}.json")))
  end

  def spec_version
    File.read(File.join(DIR, "AUTHZ_VERSION")).strip
  end
end

require_relative "support/engine_vectors"
require_relative "support/scripted_transport"

RSpec.configure do |config|
  config.extend EngineVectors
  config.disable_monkey_patching!
  config.expect_with(:rspec) { |c| c.syntax = :expect }
end
