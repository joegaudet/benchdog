# frozen_string_literal: true

require_relative "boot"
require "rails"
require "active_record/railtie"
require "action_controller/railtie"
Bundler.require

# A small app that mounts the Benchdog engine with the admin API contract fixture.
class ContractApp < Rails::Application
  config.load_defaults 7.1
  config.root = File.expand_path("..", __dir__)
  config.eager_load = true
  config.enable_reloading = false
  config.secret_key_base = "contract"
  config.hosts.clear
  config.logger = Logger.new(nil)
end
