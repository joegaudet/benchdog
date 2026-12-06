# frozen_string_literal: true

require "benchdog/authz/directory"

# Firebase Authentication (the Identity Toolkit REST API) as a directory. The steps are the
# REST form of the firebase-admin calls in packages/directory-firebase.
RSpec.describe Benchdog::Authz::Directory::Firebase do
  let(:sent) { [] }
  let(:claims) { JSON.generate({ "roles" => ["editor"], "plan" => "pro" }) }
  let(:root) { "/v1/projects/p1/accounts" }
  let(:reset) do
    { method: "POST", path: "#{root}:sendOobCode",
      body: { requestType: "PASSWORD_RESET", email: "bo@x.com", returnOobLink: true },
      response: { oobLink: "https://reset/bo" } }
  end

  def directory(steps, **options)
    transport = ScriptedTransport.new(steps)
    [described_class.new(project_id: "p1", access_token: -> { "ya29.t" }, transport: transport,
                         send_invite: ->(email, link) { sent << [email, link] }, **options), transport]
  end

  def update(id, body, path: "#{root}:update")
    { method: "POST", path: path, body: { localId: id }.merge(body), response: {} }
  end

  def lookup(id, users, path: "#{root}:lookup")
    { method: "POST", path: path, body: { localId: [id] }, response: users ? { users: users } : {} }
  end

  it "lists (with a filter by email) and gets users" do
    users = [{ localId: "uid1", email: "ana@x.com", displayName: "Ana", customAttributes: claims },
             { localId: "uid9", email: "zed@x.com", disabled: true }]
    steps = [
      { method: "GET", path: "#{root}:batchGet?maxResults=50", response: { users: users, nextPageToken: "tok" } },
      { method: "GET", path: "#{root}:batchGet?maxResults=10&nextPageToken=tok", response: {} },
      lookup("uid9", [users[1]]),
      lookup("nope", nil)
    ]
    dir, transport = directory(steps)
    expect(dir.list(query: "ana")).to eq(
      "users" => [{ "id" => "uid1", "email" => "ana@x.com", "name" => "Ana", "blocked" => false,
                    "roles" => ["editor"] }],
      "next" => "tok"
    )
    expect(dir.list(limit: 10, cursor: "tok")).to eq("users" => [])
    expect(dir.get("uid9")).to eq("id" => "uid9", "email" => "zed@x.com", "blocked" => true)
    expect(dir.get("nope")).to be_nil
    expect(transport.requests[0]["headers"]).to include("authorization" => "Bearer ya29.t")
  end

  it "invites (a user and a password reset link), disables, enables, sets roles and removes" do
    steps = [
      { method: "POST", path: root, body: { email: "bo@x.com" }, response: { localId: "uid2" } },
      update("uid2", { customAttributes: '{"roles":["viewer"]}' }),
      reset,
      update("uid1", { disableUser: true }),
      update("uid1", { disableUser: false }),
      lookup("uid1", [{ localId: "uid1", customAttributes: claims }]),
      update("uid1", { customAttributes: '{"roles":["admin"],"plan":"pro"}' }),
      { method: "POST", path: "#{root}:delete", body: { localId: "uid1" }, response: {} }
    ]
    dir, transport = directory(steps)
    expect(dir.invite(email: "bo@x.com", roles: ["viewer"])).to eq("id" => "uid2")
    expect(sent).to eq([["bo@x.com", "https://reset/bo"]])
    dir.block("uid1")
    dir.unblock("uid1")
    dir.set_idp_roles("uid1", ["admin"])
    dir.remove("uid1")
    expect(transport.remaining).to eq([])
  end

  it "uses an Identity Platform tenant: the fixed one, or the tenant of the call with tenants: true" do
    one = "/v1/projects/p1/tenants/t-1/accounts"
    two = "/v1/projects/p1/tenants/t-2/accounts"
    steps = [
      lookup("uid1", [{ localId: "uid1", tenantId: "t-1" }], path: "#{one}:lookup"),
      { method: "POST", path: two, body: { email: "bo@x.com", displayName: "Bo" }, response: { localId: "uid2" } },
      reset.merge(path: "#{two}:sendOobCode"),
      lookup("uid2", [{ localId: "uid2" }], path: "#{two}:lookup"),
      update("uid2", { customAttributes: '{"roles":["admin"]}' }, path: "#{two}:update")
    ]
    dir, transport = directory(steps, tenant_id: "t-1", tenants: true)
    expect(dir.get("uid1")).to eq("id" => "uid1", "blocked" => false, "tenant" => "t-1")
    expect(dir.invite(email: "bo@x.com", name: "Bo", tenant: "t-2")).to eq("id" => "uid2")
    dir.set_idp_roles("uid2", ["admin"], "t-2")
    expect(transport.remaining).to eq([])
  end

  it "does not use the tenant of the call without tenants: true" do
    steps = [lookup("uid1", [{ localId: "uid1" }]), update("uid1", { customAttributes: '{"roles":["admin"]}' })]
    dir, transport = directory(steps)
    dir.set_idp_roles("uid1", ["admin"], "t-2")
    expect(transport.remaining).to eq([])
  end
end
