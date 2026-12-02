# frozen_string_literal: true

require "rails/generators"
require "rails/generators/active_record"

module Benchdog
  module Generators
    # `rails generate benchdog:install` writes the migration for the ActiveRecord store.
    class InstallGenerator < ::Rails::Generators::Base
      include ::Rails::Generators::Migration

      source_root File.expand_path("templates", __dir__)

      def self.next_migration_number(dirname) = ::ActiveRecord::Generators::Base.next_migration_number(dirname)

      def create_migration_file
        migration_template "create_benchdog_tables.rb.tt", "db/migrate/create_benchdog_tables.rb"
      end
    end
  end
end
