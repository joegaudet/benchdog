# frozen_string_literal: true

# Boots the app on a new SQLite database and a free port, for the Vitest contract run
# (packages/api-tests/tests/ruby-rails.test.ts). It prints "port <n>" when it is ready.
# POST /contract/reset empties the tables and makes a new admin API.
require "tmpdir"

ENV["DATABASE_URL"] = "sqlite3:#{Dir.mktmpdir('benchdog-contract')}/contract.sqlite3?pool=16&timeout=5000"
require_relative "../config/environment"
require "puma"

ActiveRecord::Migration.verbose = false
ActiveRecord::MigrationContext.new(File.expand_path("../db/migrate", __dir__)).migrate

reset = lambda do |_env|
  Benchdog::Rails::EnvironmentRecord.delete_all
  Benchdog::Rails::AuditRecord.delete_all
  Benchdog::Rails.configure { nil }
  [204, {}, []]
end
app = Rack::URLMap.new("/contract/reset" => reset, "/" => Rails.application)

server = Puma::Server.new(app, nil, min_threads: 0, max_threads: 16)
server.add_tcp_listener("127.0.0.1", 0)
$stdout.puts "port #{server.connected_ports.first}"
$stdout.flush
server.run.join
