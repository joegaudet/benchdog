# frozen_string_literal: true

require "benchdog"
require "active_support"
require_relative "rails/configuration"
require_relative "rails/active_record_store"
require_relative "rails/helper"
require_relative "rails/controller"
require_relative "rails/engine"

# The records load with ActiveRecord, so the gem does not load ActiveRecord::Base before the app
# configures it.
ActiveSupport.on_load(:active_record) { require_relative "rails/records" }
