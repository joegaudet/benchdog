# frozen_string_literal: true

require "securerandom"
require "benchdog/authz/engines/openfga"

# The OpenFGA server of the run (bin/services).
module OpenFgaService
  URL = ENV.fetch("BENCHDOG_TEST_OPENFGA_URL") { raise "Set BENCHDOG_TEST_OPENFGA_URL (see bin/services)." }

  module_function

  # Makes a new store. Gives its id.
  def store
    Benchdog::Authz::OpenFga.client(URL, nil).call("POST", "/stores",
                                                   { "name" => "benchdog-#{SecureRandom.uuid}" })["id"]
  end

  def sync(policy, store_id)
    Benchdog::Authz::OpenFga.sync(policy, url: URL, store_id: store_id)
  end

  def engine(store_id, synced)
    Benchdog::Authz::OpenFgaEngine.new(url: URL, store_id: store_id, model_id: synced["model_id"])
  end
end

RSpec.describe Benchdog::Authz::OpenFgaEngine do
  engine_vectors("openfga", reports_policy: false) do |policy|
    store_id = OpenFgaService.store
    OpenFgaService.engine(store_id, OpenFgaService.sync(policy, store_id))
  end

  describe "Benchdog::Authz::OpenFga.sync" do
    let(:principal) { { "id" => "u1", "kind" => "user", "roles" => ["viewer"], "attributes" => {} } }
    let(:invoice) { { "kind" => "invoice", "id" => "i1", "attributes" => {} } }
    let(:store_id) { OpenFgaService.store }

    def viewer(permissions)
      { "roles" => { "viewer" => { "permissions" => permissions } }, "rules" => [] }
    end

    it "writes only the changes on a second sync, and deletes the old tuples" do
      first = OpenFgaService.sync(viewer(["invoice.read"]), store_id)
      expect(first["written"]).to be > 0
      expect(OpenFgaService.engine(store_id, first).check(principal, "read", invoice)["allow"]).to be(true)

      second = OpenFgaService.sync(viewer(["project.read"]), store_id)
      expect(second.slice("written", "deleted")).to eq({ "written" => 1, "deleted" => 1 })
      expect(OpenFgaService.engine(store_id, second).check(principal, "read", invoice)["allow"]).to be(false)
    end
  end
end
