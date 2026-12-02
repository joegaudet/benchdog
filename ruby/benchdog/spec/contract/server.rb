# frozen_string_literal: true

# Serves the admin API with the contract fixture on a free port, for the Vitest contract run
# (packages/api-tests/tests/ruby-rack.test.ts). It prints "port <n>" when it is ready.
# POST /contract/reset gives a new, empty store.
require "benchdog"
require "puma"
require "rack"
require_relative "fixture"

api = nil
reset = lambda do |_env|
  api = Benchdog::AdminApi.new(**ContractFixture.options(Benchdog::MemoryStore.new))
  [204, {}, []]
end
reset.call(nil)
app = Rack::URLMap.new("/contract/reset" => reset, "/benchdog/api" => ->(env) { api.call(env) })

server = Puma::Server.new(app, nil, min_threads: 0, max_threads: 16)
server.add_tcp_listener("127.0.0.1", 0)
$stdout.puts "port #{server.connected_ports.first}"
$stdout.flush
server.run.join
