# frozen_string_literal: true

require "benchdog/rails/authz"
require "active_job"

VECTORS = File.expand_path("../../../../../spec/vectors/authz", __dir__)

# A host model for the filter specs.
class AuthzTestResource < ActiveRecord::Base
  self.table_name = "authz_test_resources"
end

# A job that records the principal that it sees.
class AuthzTestJob < ActiveJob::Base
  include Benchdog::Rails::Authz::JobPrincipal

  cattr_accessor :seen

  def perform = self.class.seen = Benchdog::Rails::Authz::Current.principal
end

RSpec.describe Benchdog::Rails::Authz do
  before do
    ActiveRecord::Base.connection.create_table(:authz_test_resources, id: :string, force: true) do |t|
      t.string :tenant
      t.string :owner_id
      t.float :amount
      t.string :team
      t.boolean :archived
      t.string :visibility
    end
  end

  let(:fields) do
    { "resource.id" => "id", "resource.tenant" => "tenant", "resource.attributes.ownerId" => "owner_id",
      "resource.attributes.amount" => "amount", "resource.attributes.team" => "team",
      "resource.attributes.archived" => "archived", "resource.attributes.visibility" => "visibility" }
  end
  let(:plan_doc) { JSON.parse(File.read(File.join(VECTORS, "plan.json"))) }

  def store(resources)
    AuthzTestResource.delete_all
    resources.each do |r|
      a = r["attributes"]
      AuthzTestResource.create!(id: r["id"], tenant: r["tenant"], owner_id: a["ownerId"], amount: a["amount"],
                                team: a["team"], archived: a["archived"], visibility: a["visibility"])
    end
  end

  it "filters a relation as each plan vector (SPEC 11.7) on SQLite" do
    plan_doc.fetch("cases").each do |c|
      store(c["resources"])
      plan = Benchdog::Authz.plan(plan_doc["policy"], c["principal"], c["action"], c["kind"], c["context"])
      ids = described_class.where(AuthzTestResource.all, plan, fields).order(:id).pluck(:id)
      expect(ids).to eq(c.dig("expect", "matches").sort), c["name"]
    end
  end

  it "keeps the null rules of SPEC 11.3 in SQL" do
    rows = [{ "id" => "a", "tenant" => "t1", "attributes" => { "ownerId" => "u1", "team" => "red" } },
            { "id" => "b", "attributes" => {} }]
    store(rows)
    plan = { "condition" => { "not" => { "in" => [{ "ref" => "resource.attributes.team" }, ["red", nil]] } } }
    expect(described_class.where(AuthzTestResource.all, plan, fields).pluck(:id)).to eq([])
    plan = { "condition" => { "ne" => [{ "ref" => "resource.attributes.ownerId" }, "u1"] } }
    expect(described_class.where(AuthzTestResource.all, plan, fields).pluck(:id)).to eq(["b"])
  end

  describe Benchdog::Rails::Authz::Readers do
    it "reads the claims of an OmniAuth auth hash" do
      auth = { "uid" => "auth0|1", "extra" => { "raw_info" => { "org_id" => "acme", "email" => "a@b" } } }
      expect(described_class.omniauth(auth)).to eq("sub" => "auth0|1", "org_id" => "acme", "email" => "a@b")
    end

    it "makes a principal from a Devise user" do
      user = Struct.new(:id, :email).new(7, "a@b")
      principal = described_class.devise(user, roles: ->(u) { u.id == 7 ? ["viewer"] : [] })
      expect(principal).to eq("id" => "7", "kind" => "user", "roles" => ["viewer"],
                              "attributes" => { "email" => "a@b" })
    end

    it "makes a principal from Rodauth" do
      rodauth = Struct.new(:account_id, :account).new(9, { email: "c@d" })
      expect(described_class.rodauth(rodauth, roles: ->(_id) { ["admin"] }))
        .to eq("id" => "9", "kind" => "user", "roles" => ["admin"], "attributes" => { "email" => "c@d" })
      expect(described_class.rodauth(Struct.new(:account_id, :account).new(nil, nil), roles: ->(_) { [] })).to be_nil
    end
  end

  it "keeps the principal of the request in a job (ActiveJob)" do
    principal = { "id" => "val", "kind" => "user", "roles" => ["viewer"], "attributes" => {} }
    data = Benchdog::Rails::Authz::Current.set(principal: principal) { AuthzTestJob.new.serialize }
    AuthzTestJob.seen = nil
    ActiveJob::Base.execute(data)
    expect(AuthzTestJob.seen).to eq(principal)
  end
end
