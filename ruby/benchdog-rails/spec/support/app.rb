# frozen_string_literal: true

require "tmpdir"
require "logger"
require "rails"
require "active_record/railtie"
require "action_controller/railtie"
require "benchdog/rails"

DB_DIR = Dir.mktmpdir("benchdog-rails")
ENV["DATABASE_URL"] = "sqlite3:#{DB_DIR}/test.sqlite3?pool=16&timeout=5000"

# The smallest Rails app that mounts the engine, for the specs.
class TestApp < Rails::Application
  config.load_defaults 7.1
  config.eager_load = false
  config.secret_key_base = "test"
  config.hosts.clear
  config.logger = Logger.new(nil)
end

# A page that uses the concern and the helper.
class PagesController < ActionController::Base
  include Benchdog::Rails::Controller

  def show
    render inline: "<%= benchdog_payload_tag %><%= benchdog_enabled?('beta') ? 'beta on' : 'beta off' %>"
  end

  private

  def current_user = Struct.new(:id).new(7)
end

TestApp.initialize!
TestApp.routes.draw do
  mount Benchdog::Rails::Engine, at: "/benchdog"
  get "/page" => "pages#show"
end

# Makes the tables with the migration of the install generator.
module Migrate
  def self.up
    require "generators/benchdog/install/install_generator"
    dir = Dir.mktmpdir
    Benchdog::Generators::InstallGenerator.start(["--quiet"], destination_root: dir)
    Dir["#{dir}/db/migrate/*.rb"].each { |file| require file }
    CreateBenchdogTables.migrate(:up)
  end
end
ActiveRecord::Migration.verbose = false
Migrate.up
