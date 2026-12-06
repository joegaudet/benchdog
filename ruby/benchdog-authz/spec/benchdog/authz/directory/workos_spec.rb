# frozen_string_literal: true

require "benchdog/authz/directory"

# WorkOS User Management as a directory, as packages/directory-workos tests it.
RSpec.describe Benchdog::Authz::Directory::Workos do
  let(:membership) { { data: [{ id: "om_1", organization_id: "org_1", status: "active" }] } }

  def directory(steps)
    transport = ScriptedTransport.new(steps)
    [described_class.new(api_key: "sk_test", transport: transport), transport]
  end

  it "lists and gets users" do
    steps = [
      { method: "GET", path: "/user_management/users?limit=50&email=ana%40x.com",
        response: { data: [{ id: "user_1", email: "ana@x.com", first_name: "Ana" }],
                    list_metadata: { after: "user_1" } } },
      { method: "GET", path: "/user_management/users?limit=50&after=user_1",
        response: { data: [], list_metadata: { after: nil } } },
      { method: "GET", path: "/user_management/users/user_1",
        response: { id: "user_1", email: "ana@x.com" } },
      { method: "GET", path: "/user_management/users/user_9", status: 404, response: {} }
    ]
    dir, transport = directory(steps)
    expect(dir.list(query: "ana@x.com")).to eq(
      "users" => [{ "id" => "user_1", "email" => "ana@x.com", "name" => "Ana" }], "next" => "user_1"
    )
    expect(dir.list(cursor: "user_1")).to eq("users" => [])
    expect(dir.get("user_1")).to eq("id" => "user_1", "email" => "ana@x.com")
    expect(dir.get("user_9")).to be_nil
    expect(transport.remaining).to eq([])
  end

  it "invites, deactivates, reactivates, sets the role and removes" do
    memberships = "/user_management/organization_memberships"
    steps = [
      { method: "POST", path: "/user_management/invitations",
        body: { email: "bo@x.com", organization_id: "org_1", role_slug: "admin" }, response: { id: "inv_1" } },
      { method: "GET", path: "#{memberships}?user_id=user_1", response: membership },
      { method: "PUT", path: "#{memberships}/om_1/deactivate", response: {} },
      { method: "GET", path: "#{memberships}?user_id=user_1", response: membership },
      { method: "PUT", path: "#{memberships}/om_1/reactivate", response: {} },
      { method: "GET", path: "#{memberships}?user_id=user_1&organization_id=org_1", response: membership },
      { method: "PUT", path: "#{memberships}/om_1", body: { role_slug: "viewer" }, response: {} },
      { method: "DELETE", path: "/user_management/users/user_1", status: 204 }
    ]
    dir, transport = directory(steps)
    expect(dir.invite(email: "bo@x.com", tenant: "org_1", roles: ["admin"])).to eq({})
    dir.block("user_1")
    dir.unblock("user_1")
    dir.set_idp_roles("user_1", ["viewer"], "org_1")
    dir.remove("user_1")
    expect(transport.remaining).to eq([])
  end

  it "needs an organization and one role, and a membership in the organization" do
    dir, = directory([{ method: "GET",
                        path: "/user_management/organization_memberships?user_id=user_1&organization_id=org_2",
                        response: { data: [] } }])
    error = Benchdog::Authz::Directory::Error
    expect { dir.set_idp_roles("user_1", ["viewer"]) }.to raise_error(error, /organization membership/)
    expect { dir.set_idp_roles("user_1", %w[a b], "org_1") }.to raise_error(error, /one role/)
    expect { dir.set_idp_roles("user_1", ["viewer"], "org_2") }.to raise_error(error, /not in the organization org_2/)
  end
end
