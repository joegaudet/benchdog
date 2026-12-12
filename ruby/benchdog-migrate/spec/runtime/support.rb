# frozen_string_literal: true

require "benchdog/migrate/rails"
require "stringio"

# The runtime specs need a PostgreSQL database: BENCHDOG_TEST_POSTGRES_URL. They run the files
# that the compiler wrote (spec/vectors/migrate/compile), so they test the compiler output too.
module RuntimeSupport
  URL = ENV.fetch("BENCHDOG_TEST_POSTGRES_URL", "")
  SCHEMA = "benchdog_migrate_spec"
  SKIP = URL.empty? && "BENCHDOG_TEST_POSTGRES_URL is not set"
  GOLDEN = File.join(MigrateVectors::DIR, "vectors/migrate/compile")

  class Customer < ActiveRecord::Base
    self.table_name = "customers"
  end

  class User < ActiveRecord::Base
    self.table_name = "users"
  end

  # The forward hook of the split_customer_name plan.
  module SplitName
    def self.call(row)
      first, last = row["name"].to_s.strip.split(" ", 2)
      { "first_name" => first, "last_name" => last }
    end
  end

  module_function

  def connect
    # The tables are in a schema of their own. The spec does not change the other tables.
    ActiveRecord::Base.establish_connection(url: URL, schema_search_path: SCHEMA)
    ActiveRecord::Migration.verbose = false
    connection = ActiveRecord::Base.connection
    connection.execute("DROP SCHEMA IF EXISTS #{SCHEMA} CASCADE")
    connection.execute("CREATE SCHEMA #{SCHEMA}")
    connection.create_table(:customers) { |t| t.text :name }
    connection.create_table(:users) { |t| t.string :email }
    migrate("init/rails/db/migrate/20261212070000_create_benchdog_migrate_ledger.rb")
    [Customer, User].each do |model|
      model.ignored_columns = []
      model.reset_column_information
    end
  end

  # Runs a migration file of the compiler.
  def migrate(path)
    source = File.read(File.join(GOLDEN, path))
    name = source[/^class (\w+)/, 1]
    Object.send(:remove_const, name) if Object.const_defined?(name)
    load File.join(GOLDEN, path)
    Object.const_get(name).new.migrate(:up)
    [Customer, User].each(&:reset_column_information)
  end

  # The manifest of a golden plan, with the changes of a spec.
  def manifest(id, model:, **changes)
    data = JSON.parse(File.read(File.join(GOLDEN, id, "expected/benchdog/migrate/#{id}.lock.json")))
    data["host"] = { "model" => model }
    data["forwardHook"] = "RuntimeSupport::SplitName" if data["forwardHook"]
    changes.each { |key, value| data[key.to_s] = data[key.to_s].merge(value) }
    Benchdog::Migrate::Manifest.new(data)
  end

  # A runtime with a clock that the spec moves, no phase cache and no sleep.
  def runtime(manifest, offset)
    Benchdog::Migrate.reset_runtime!
    runtime = Benchdog::Migrate.configure do |config|
      config.cache_ttl = 0
      config.clock = -> { Time.now.utc + offset.fetch(:seconds, 0) }
      config.build = "b1"
    end
    runtime.register(manifest)
    runtime.install_models
    runtime
  end

  def cli(*args)
    out = StringIO.new
    code = Benchdog::Migrate::CLI.new(args, out:).run
    [code, out.string]
  end
end
