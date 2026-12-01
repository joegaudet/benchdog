# frozen_string_literal: true

# Checks the Flipper-compatible vectors against the real Flipper gem, and writes
# vectors/bucket.json with Flipper's bucket function. Benchdog's own cores do not compute
# these expected results, so the vectors test Benchdog against Flipper.
#
#   gem install flipper -v 1.5.1 --install-dir /tmp/flipper-gems
#   GEM_HOME=/tmp/flipper-gems ruby spec/tools/flipper-oracle.rb
#
# A case with "flipper": false uses a Benchdog feature that Flipper does not have, or a
# result where the spec differs from Flipper on purpose. The oracle skips it.

require "json"
require "time"
require "zlib"
require "flipper"

FLIPPER_VERSION = "1.5.1"
abort "Use Flipper #{FLIPPER_VERSION}, not #{Flipper::VERSION}" unless Flipper::VERSION == FLIPPER_VERSION

ROOT = File.expand_path("..", __dir__)

Actor = Struct.new(:flipper_id, :flipper_properties)

# Flipper reads the clock and a random number. The vectors give both in the context.
module Oracle
  class << self
    attr_accessor :now, :random
  end
end
Flipper::Expressions::Now.define_singleton_method(:call) { Oracle.now }
Flipper::Gates::PercentageOfTime.send(:define_method, :rand) { Oracle.random }

def flipper_for(flag, groups)
  Flipper.unregister_groups
  groups.each do |name, ids|
    Flipper.register(name.to_sym) { |actor| ids.include?(actor.flipper_id) }
  end
  flipper = Flipper.new(Flipper::Adapters::Memory.new)
  feature = flipper[flag.fetch("key")]
  gates = flag.fetch("gates", {})
  feature.enable if gates["boolean"]
  gates.fetch("actors", []).each { |id| feature.enable_actor(Actor.new(id, {})) }
  gates.fetch("groups", []).each { |name| feature.enable_group(name.to_sym) }
  feature.enable_percentage_of_actors(gates["percentageOfActors"]) if gates["percentageOfActors"]
  feature.enable_percentage_of_time(gates["percentageOfTime"]) if gates["percentageOfTime"]
  feature.enable_expression(Flipper::Expression.build(gates["expression"])) if gates.key?("expression")
  feature
end

def compatible?(flag)
  (flag["type"] || "boolean") == "boolean" &&
    flag["enabled"] != false &&
    %w[rules prerequisites schedule fallthrough].none? { |k| flag.key?(k) }
end

failures = []
checked = 0
Dir[File.join(ROOT, "vectors/eval/*.json")].sort.each do |path|
  doc = JSON.parse(File.read(path))
  flags = doc.fetch("flagSet").fetch("flags")
  doc.fetch("cases").each do |c|
    next if c["flipper"] == false

    flag = flags.fetch(c.fetch("flag"))
    unless compatible?(flag)
      failures << "#{File.basename(path)}: #{c["name"]}: the flag uses Benchdog-only fields; mark the case \"flipper\": false"
      next
    end

    ctx = c.fetch("context")
    Oracle.now = Time.parse(ctx.fetch("now", "2026-01-01T00:00:00Z")).utc
    Oracle.random = ctx.fetch("random", 0.999)
    actor = ctx["actor"]&.then do |a|
      Actor.new(a.fetch("id"), a.fetch("attributes", {}).merge("flipper_id" => a.fetch("id")))
    end
    feature = flipper_for(flag, doc.fetch("groups", {}))
    flipper_says = actor ? feature.enabled?(actor) : feature.enabled?
    checked += 1
    next if flipper_says == c.fetch("expect").fetch("value")

    failures << "#{File.basename(path)}: #{c["name"]}: Flipper says #{flipper_says}"
  end
end

texts = %w[ramp ramp-precise theme:variant theme:beta scheduled-ramp expr-pct].flat_map do |key|
  (1..12).map { |i| "#{key}user:#{i}" }
end
texts += ["", "a", "expr-pct", "ünïcödé", "flag🚩user:1"]
buckets = texts.map { |t| { "text" => t, "bucket" => Zlib.crc32(t) % 100_000 } }
File.write(
  File.join(ROOT, "vectors/bucket.json"),
  "#{JSON.pretty_generate({
    "description" => "bucket(text) = crc32(utf8(text)) mod 100000, from Flipper #{FLIPPER_VERSION}'s Zlib.crc32.",
    "cases" => buckets
  })}\n"
)

puts "Flipper #{Flipper::VERSION}: #{checked} cases checked, #{failures.size} failures; #{buckets.size} buckets written"
failures.each { |f| puts "  FAIL #{f}" }
exit(failures.empty? ? 0 : 1)
