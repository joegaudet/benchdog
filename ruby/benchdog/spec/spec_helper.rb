# frozen_string_literal: true

require "benchdog"
require_relative "support/vectors"

RSpec.configure do |config|
  config.disable_monkey_patching!
  config.expect_with(:rspec) { |c| c.syntax = :expect }
end
