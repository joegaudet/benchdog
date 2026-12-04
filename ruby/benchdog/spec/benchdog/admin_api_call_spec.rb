# frozen_string_literal: true

require "stringio"

RSpec.describe Benchdog::AdminApi, "#call" do
  def client_payload(**options)
    api = described_class.new(store: Benchdog::MemoryStore.new, environments: [{ name: "production" }],
                              authenticate: ->(_) { { "id" => "alice" } }, role_for: ->(_, _) { "admin" }, **options)
    _status, _headers, body = api.call({ "REQUEST_METHOD" => "GET", "PATH_INFO" => "/client", "QUERY_STRING" => "",
                                         "rack.input" => StringIO.new })
    JSON.parse(body.join)
  end

  let(:rules) { { "salt" => "s3cret", "unmask" => ["[data-test-price]"] } }

  it "serves the Observe rules in GET /client" do
    expect(client_payload(observe_rules: rules)["rules"]).to eq(rules)
  end

  it "leaves out the rules when the host gives none" do
    expect(client_payload).not_to have_key("rules")
  end
end
