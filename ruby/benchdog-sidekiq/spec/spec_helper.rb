# frozen_string_literal: true

require "benchdog/sidekiq"

RSpec.configure do |config|
  config.disable_monkey_patching!
  config.expect_with(:rspec) { |c| c.syntax = :expect }
end
