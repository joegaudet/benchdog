# frozen_string_literal: true

require_relative "support/app"
require "rack/mock"

RSpec.configure do |config|
  config.disable_monkey_patching!
  config.expect_with(:rspec) { |c| c.syntax = :expect }
end
