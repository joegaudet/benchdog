# frozen_string_literal: true

require "flipper/adapters/http"
require "puma"
require "rack"

RSpec.describe Benchdog::Flipper::Api do
  let(:store) { Benchdog::MemoryStore.new }
  let!(:server) do
    app = Rack::URLMap.new("/flipper" => described_class.new(store: store, environment: "production"))
    Puma::Server.new(app, nil, min_threads: 0, max_threads: 4).tap do |server|
      server.add_tcp_listener("127.0.0.1", 0)
      server.run
    end
  end
  let(:flipper) do
    url = "http://127.0.0.1:#{server.connected_ports.first}/flipper"
    Flipper.new(Flipper::Adapters::Http.new(url: url)).tap do |f|
      f.register(:staff) { |actor| actor.flipper_id == "user:1" } unless f.group_exists?(:staff)
    end
  end
  let(:benchdog) do
    Benchdog::Client.new(store: store, environment: "production",
                         groups: { "staff" => ->(actor) { actor["id"] == "user:1" } })
  end

  after { server.stop(true) }

  def put(flag)
    store.write("production", { "kind" => "putFlag", "flag" => flag },
                { "actor" => { "id" => "test" }, "source" => "code" })
  end

  it "gives a Flipper client the same answers as a Benchdog client" do
    flipper.enable(:everyone)
    flipper.enable(:gone)
    flipper.disable(:gone)
    flipper.enable_actor(:beta, Flipper::Actor.new("user:2"))
    flipper.enable_group(:beta, :staff)
    flipper.enable_percentage_of_actors(:checkout, 25)
    benchdog.refresh

    expect(store.load("production")["flags"]).to eq(
      "everyone" => { "key" => "everyone", "gates" => { "boolean" => true } },
      "gone" => { "key" => "gone" },
      "beta" => { "key" => "beta", "gates" => { "actors" => ["user:2"], "groups" => ["staff"] } },
      "checkout" => { "key" => "checkout", "gates" => { "percentageOfActors" => 25 } }
    )
    answers = (1..200).flat_map do |i|
      actor = Flipper::Actor.new("user:#{i}")
      %w[everyone gone beta checkout].map do |key|
        flipper.enabled?(key, actor) == benchdog.enabled?(key, { "id" => actor.flipper_id })
      end
    end
    expect(answers.uniq).to eq([true])
  end

  it "removes an actor, a percentage and a feature, and clears a feature" do
    flipper.enable_actor(:beta, Flipper::Actor.new("user:2"))
    flipper.enable_percentage_of_actors(:beta, 10)
    flipper.disable_actor(:beta, Flipper::Actor.new("user:2"))
    flipper.disable_percentage_of_actors(:beta)
    expect(store.load("production")["flags"]["beta"]).to eq("key" => "beta")
    flipper.enable(:beta)
    flipper[:beta].clear
    expect(store.load("production")["flags"]["beta"]).to eq("key" => "beta")
    flipper.remove(:beta)
    expect(store.load("production")["flags"]).to eq({})
  end

  it "makes a Benchdog audit entry for each write" do
    flipper.enable(:beta)
    flipper.enable_actor(:beta, Flipper::Actor.new("user:2"))
    log = store.audit_log("production")
    expect(log.map { |e| [e["action"], e["actor"]["id"], e["source"]] })
      .to eq([%w[flag.create flipper-api api], %w[flag.update flipper-api api], %w[flag.update flipper-api api]])
    # Flipper's enable calls POST /features (the create), then the gate route.
    expect(log.map do |e|
      e["reason"]
    end).to eq(["Flipper API: POST /features", "Flipper API: POST /features/beta/boolean",
                "Flipper API: POST /features/beta/actors"])
    expect(Benchdog::Audit.verify_chain(log)).to eq("valid" => true)
  end

  it "leaves out a flag that Flipper cannot show, and refuses to read or change it" do
    put({ "key" => "plain", "gates" => { "boolean" => true }, "tags" => ["client"] })
    put({ "key" => "theme", "type" => "string", "variations" => [{ "key" => "a", "value" => "a" }],
          "offVariation" => "a", "onVariation" => "a" })
    expect(flipper.features.map(&:key)).to eq(["plain"])
    expect { flipper.enabled?(:theme) }.to raise_error(Flipper::Adapters::Http::Error, /422/)
    expect { flipper.enable(:theme) }.to raise_error(Flipper::Adapters::Http::Error, /422/)
    expect(store.load("production")["flags"]["theme"]["variations"]).to eq([{ "key" => "a", "value" => "a" }])
  end

  it "keeps the fields that Flipper does not show when it changes the gates" do
    put({ "key" => "plain", "tags" => ["client"] })
    flipper.enable(:plain)
    expect(store.load("production")["flags"]["plain"]).to eq("key" => "plain", "gates" => { "boolean" => true },
                                                             "tags" => ["client"])
  end
end
