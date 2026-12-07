# frozen_string_literal: true

require "benchdog/otel"
require_relative "support/otel_helpers"

RSpec.configure do |config|
  config.disable_monkey_patching!
  config.expect_with(:rspec) { |c| c.syntax = :expect }
  config.include OtelHelpers
end
