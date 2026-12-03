# frozen_string_literal: true

require "benchdog/authz/directory"

# The Supabase Auth admin API as a directory, as packages/directory-supabase tests it.
RSpec.describe Benchdog::Authz::Directory::Supabase do
  let(:user) do
    { id: "u1", email: "ana@x.com", user_metadata: { name: "Ana" }, app_metadata: { roles: ["viewer"] },
      banned_until: nil }
  end
  let(:banned) { { id: "u2", email: "bo@x.com", banned_until: "2999-01-01T00:00:00Z" } }

  def directory(steps)
    transport = ScriptedTransport.new(steps)
    [described_class.new(url: "https://abc.supabase.co/", service_role_key: "srk", transport: transport), transport]
  end

  it "lists (with a filter by email) and gets users" do
    steps = [
      { method: "GET", path: "/auth/v1/admin/users?page=1&per_page=50",
        response: { users: [user, banned] } },
      { method: "GET", path: "/auth/v1/admin/users/u2", response: banned },
      { method: "GET", path: "/auth/v1/admin/users/u3",
        response: { id: "u3", app_metadata: { tenant: "acme" },
                    banned_until: "2001-01-01T00:00:00Z" } },
      { method: "GET", path: "/auth/v1/admin/users?page=2&per_page=1",
        response: { users: [{ id: "u4" }] } }
    ]
    dir, transport = directory(steps)
    expect(dir.list(query: "ana")).to eq(
      "users" => [{ "id" => "u1", "email" => "ana@x.com", "name" => "Ana", "blocked" => false, "roles" => ["viewer"] }]
    )
    expect(dir.get("u2")).to include("blocked" => true)
    expect(dir.get("u3")).to eq("id" => "u3", "blocked" => false, "tenant" => "acme")
    expect(dir.list(limit: 1, cursor: "2")).to eq("users" => [{ "id" => "u4", "blocked" => false }], "next" => "3")
    expect(transport.requests[0]["headers"]).to include("apikey" => "srk", "authorization" => "Bearer srk")
  end

  it "invites, bans, unbans, sets roles and removes" do
    steps = [
      { method: "POST", path: "/auth/v1/invite", body: { email: "cy@x.com" },
        response: { id: "u3" } },
      { method: "PUT", path: "/auth/v1/admin/users/u3",
        body: { app_metadata: { tenant: "acme", roles: ["viewer"] } }, response: {} },
      { method: "POST", path: "/auth/v1/invite", body: { email: "dy@x.com" },
        response: { id: "u5" } },
      { method: "PUT", path: "/auth/v1/admin/users/u1", body: { ban_duration: "876000h" },
        response: {} },
      { method: "PUT", path: "/auth/v1/admin/users/u1", body: { ban_duration: "none" },
        response: {} },
      { method: "PUT", path: "/auth/v1/admin/users/u1",
        body: { app_metadata: { roles: ["admin"] } }, response: {} },
      { method: "DELETE", path: "/auth/v1/admin/users/u1", response: {} }
    ]
    dir, transport = directory(steps)
    expect(dir.invite(email: "cy@x.com", tenant: "acme", roles: ["viewer"])).to eq("id" => "u3")
    expect(dir.invite(email: "dy@x.com")).to eq("id" => "u5")
    dir.block("u1")
    dir.unblock("u1")
    dir.set_idp_roles("u1", ["admin"])
    dir.remove("u1")
    expect(transport.remaining).to eq([])
  end
end
