# frozen_string_literal: true

# Serves the admin API with the contract fixture on a free port, for the Vitest contract run
# (packages/api-tests/tests/ruby-rack.test.ts). It prints "port <n>" when it is ready.
require "benchdog"
require "puma"
require "rack"
require_relative "fixture"

api = Benchdog::AdminApi.new(**ContractFixture.options(Benchdog::MemoryStore.new))
server = Puma::Server.new(Rack::URLMap.new("/benchdog/api" => api), nil, min_threads: 0, max_threads: 16)
server.add_tcp_listener("127.0.0.1", 0)
$stdout.puts "port #{server.connected_ports.first}"
$stdout.flush
server.run.join
