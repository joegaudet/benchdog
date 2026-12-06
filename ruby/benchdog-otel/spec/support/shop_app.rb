# frozen_string_literal: true

require "logger"
require "rails"
require "action_controller/railtie"
require "opentelemetry/instrumentation/action_pack"
require_relative "otel_helpers"

# The smallest Rails app with the OpenTelemetry ActionPack instrumentation, for the specs. Its root is
# the shop fixture, so the code origin is relative to it.
class ShopApp < Rails::Application
  config.root = "#{OtelHelpers::FIXTURES}/shop"
  config.load_defaults 7.1
  config.eager_load = false
  config.secret_key_base = "test"
  config.hosts.clear
  config.logger = Logger.new(nil)
  config.action_dispatch.show_exceptions = :all
  config.action_controller.allow_forgery_protection = false
end

# The ActionPack instrumentation installs the Rack middleware before the app initializes.
Object.new.extend(OtelHelpers).configure_otel { |c| c.use "OpenTelemetry::Instrumentation::ActionPack" }
ShopApp.initialize!
ShopApp.routes.draw { resources :orders, only: %i[index create] }
require_relative "../fixtures/shop/app/services/payment_service"
require_relative "../fixtures/shop/app/controllers/orders_controller"
