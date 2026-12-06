# frozen_string_literal: true

require "benchdog/authz/directory"

# The Clerk Backend API as a directory, as packages/directory-clerk tests it.
RSpec.describe Benchdog::Authz::Directory::Clerk do
  let(:user) do
    { id: "user_1", first_name: "Ana", last_name: "Li", banned: false, primary_email_address_id: "e1",
      email_addresses: [{ id: "e1", email_address: "ana@x.com" }] }
  end

  def directory(steps)
    transport = ScriptedTransport.new(steps)
    [described_class.new(secret_key: "sk_test", transport: transport), transport]
  end

  it "lists and gets users" do
    steps = [
      { method: "GET", path: "/v1/users?limit=50&offset=0&query=ana", response: [user] },
      { method: "GET", path: "/v1/users/user_1", response: user.merge(banned: true) },
      { method: "GET", path: "/v1/users/user_9", status: 404, response: { errors: [] } }
    ]
    dir, transport = directory(steps)
    expect(dir.list(query: "ana")).to eq(
      "users" => [{ "id" => "user_1", "email" => "ana@x.com", "name" => "Ana Li", "blocked" => false }]
    )
    expect(dir.get("user_1")).to include("blocked" => true)
    expect(dir.get("user_9")).to be_nil
    expect(transport.remaining).to eq([])
    expect(transport.requests[0]["headers"]).to include("authorization" => "Bearer sk_test")
  end

  it "gives the next offset when the page is full" do
    dir, = directory([{ method: "GET", path: "/v1/users?limit=1&offset=5", response: [{ id: "user_2" }] }])
    expect(dir.list(limit: 1, cursor: "5")).to eq("users" => [{ "id" => "user_2" }], "next" => "6")
  end

  it "invites to the app or to an organization, bans, unbans, removes and sets the org role" do
    steps = [
      { method: "POST", path: "/v1/invitations", body: { email_address: "bo@x.com" },
        response: { id: "inv_1" } },
      { method: "POST", path: "/v1/organizations/org_1/invitations",
        body: { email_address: "cy@x.com", role: "org:admin" }, response: { id: "orginv_1" } },
      { method: "POST", path: "/v1/users/user_1/ban", response: user },
      { method: "POST", path: "/v1/users/user_1/unban", response: user },
      { method: "PATCH", path: "/v1/organizations/org_1/memberships/user_1",
        body: { role: "org:viewer" }, response: {} },
      { method: "DELETE", path: "/v1/users/user_1", response: { deleted: true } }
    ]
    dir, transport = directory(steps)
    expect(dir.invite(email: "bo@x.com")).to eq({})
    dir.invite(email: "cy@x.com", tenant: "org_1", roles: ["admin"])
    dir.block("user_1")
    dir.unblock("user_1")
    dir.set_idp_roles("user_1", ["viewer"], "org_1")
    dir.remove("user_1")
    expect(transport.remaining).to eq([])
  end

  it "needs an organization for roles (one role for each membership)" do
    dir, = directory([])
    expect { dir.set_idp_roles("user_1", ["viewer"]) }.to raise_error(Benchdog::Authz::Directory::Error, /organization/)
    expect do
      dir.set_idp_roles("user_1", %w[a b], "org_1")
    end.to raise_error(Benchdog::Authz::Directory::Error, /one role/)
  end
end
