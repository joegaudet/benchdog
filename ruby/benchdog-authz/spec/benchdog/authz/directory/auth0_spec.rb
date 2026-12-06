# frozen_string_literal: true

require "benchdog/authz/directory"

# The Auth0 Management API as a directory, as packages/directory-auth0 tests it.
RSpec.describe Benchdog::Authz::Directory::Auth0 do
  let(:token) do
    { method: "POST", path: "/oauth/token",
      body: { grant_type: "client_credentials", client_id: "cid", client_secret: "sec",
              audience: "https://acme.us.auth0.com/api/v2/" },
      response: { access_token: "mgmt", expires_in: 86_400 } }
  end
  let(:sent) { [] }
  let(:now) { [Time.at(1_000)] }

  before { allow(Time).to receive(:now) { now[0] } }

  def directory(steps)
    transport = ScriptedTransport.new([token, *steps])
    [described_class.new(domain: "https://acme.us.auth0.com/", client_id: "cid", client_secret: "sec",
                         connection: "Username-Password-Authentication", transport: transport,
                         send_invite: ->(email, link) { sent << [email, link] }), transport]
  end

  it "lists users with a search, page by page, and gets one" do
    steps = [
      { method: "GET", path: "/api/v2/users?per_page=50&page=0&search_engine=v3&q=email%3A*ana*",
        response: [{ user_id: "auth0|1", email: "ana@x.com", name: "Ana", blocked: false }] },
      { method: "GET", path: "/api/v2/users/auth0%7C1",
        response: { user_id: "auth0|1", email: "ana@x.com", blocked: true } },
      { method: "GET", path: "/api/v2/users/auth0%7C9", status: 404, response: { statusCode: 404 } }
    ]
    dir, transport = directory(steps)
    expect(dir.list(query: "ana")).to eq(
      "users" => [{ "id" => "auth0|1", "email" => "ana@x.com", "name" => "Ana", "blocked" => false }]
    )
    expect(dir.get("auth0|1")).to eq("id" => "auth0|1", "email" => "ana@x.com", "blocked" => true)
    expect(dir.get("auth0|9")).to be_nil
    expect(transport.remaining).to eq([])
  end

  it "gives the next page when the page is full" do
    dir, = directory([{ method: "GET", path: "/api/v2/users?per_page=1&page=3&search_engine=v3",
                        response: [{ user_id: "auth0|1" }] }])
    expect(dir.list(limit: 1, cursor: "3")).to eq("users" => [{ "id" => "auth0|1" }], "next" => "4")
  end

  it "invites (a user and a password change ticket), blocks, unblocks and removes" do
    steps = [
      { method: "POST", path: "/api/v2/users", response: { user_id: "auth0|2" } },
      { method: "POST", path: "/api/v2/tickets/password-change", body: { user_id: "auth0|2" },
        response: { ticket: "https://t" } },
      { method: "PATCH", path: "/api/v2/users/auth0%7C2", body: { blocked: true }, response: {} },
      { method: "PATCH", path: "/api/v2/users/auth0%7C2", body: { blocked: false }, response: {} },
      { method: "DELETE", path: "/api/v2/users/auth0%7C2", status: 204 }
    ]
    dir, transport = directory(steps)
    expect(dir.invite(email: "bo@x.com")).to eq("id" => "auth0|2")
    expect(sent).to eq([["bo@x.com", "https://t"]])
    dir.block("auth0|2")
    dir.unblock("auth0|2")
    dir.remove("auth0|2")
    expect(transport.remaining).to eq([])
  end

  it "sends a strong random password and the name with the new user" do
    dir, transport = directory([{ method: "POST", path: "/api/v2/users", response: { user_id: "auth0|2" } },
                                { method: "POST", path: "/api/v2/tickets/password-change",
                                  response: { ticket: "https://t" } }])
    dir.invite(email: "bo@x.com", name: "Bo")
    made = transport.requests[1]
    expect(made["body"]).to include("email" => "bo@x.com", "name" => "Bo", "email_verified" => false,
                                    "connection" => "Username-Password-Authentication")
    expect(made["body"]["password"]).to match(/\A\h{8}-\h{4}-\h{4}-\h{4}-\h{12}Aa1!\z/)
    expect(made["headers"]).to include("authorization" => "Bearer mgmt", "content-type" => "application/json")
  end

  it "keeps the token until it expires, then gets a new one" do
    users = { method: "GET", path: "/api/v2/users/u1", response: { user_id: "u1" } }
    dir, transport = directory([users, users, token, users])
    dir.get("u1")
    now[0] += 86_000
    dir.get("u1")
    now[0] += 400
    dir.get("u1")
    expect(transport.remaining).to eq([])
  end

  it "sets the roles: adds the missing ones and removes the others" do
    steps = [
      { method: "GET", path: "/api/v2/roles?per_page=100",
        response: [{ id: "rol_v", name: "viewer" }, { id: "rol_a", name: "admin" }] },
      { method: "GET", path: "/api/v2/users/auth0%7C1/roles", response: [{ id: "rol_a", name: "admin" }] },
      { method: "DELETE", path: "/api/v2/users/auth0%7C1/roles", body: { roles: ["rol_a"] }, status: 204 },
      { method: "POST", path: "/api/v2/users/auth0%7C1/roles", body: { roles: ["rol_v"] }, status: 204 }
    ]
    dir, transport = directory(steps)
    dir.set_idp_roles("auth0|1", ["viewer"])
    expect(transport.remaining).to eq([])
  end

  it "sets the roles in an organization" do
    steps = [
      { method: "GET", path: "/api/v2/roles?per_page=100", response: [{ id: "rol_v", name: "viewer" }] },
      { method: "GET", path: "/api/v2/organizations/org_1/members/auth0%7C1/roles", response: [] },
      { method: "POST", path: "/api/v2/organizations/org_1/members/auth0%7C1/roles",
        body: { roles: ["rol_v"] }, status: 204 }
    ]
    dir, transport = directory(steps)
    dir.set_idp_roles("auth0|1", ["viewer"], "org_1")
    expect(transport.remaining).to eq([])
  end

  it "refuses an unknown role name" do
    dir, = directory([{ method: "GET", path: "/api/v2/roles?per_page=100", response: [] }])
    expect { dir.set_idp_roles("auth0|1", ["nope"]) }.to raise_error(Benchdog::Authz::Directory::Error, /nope/)
  end

  it "raises an error for a status that is not 2xx" do
    dir, = directory([{ method: "GET", path: "/api/v2/users/u1", status: 500, response: {} }])
    expect { dir.get("u1") }.to raise_error(Benchdog::Authz::Directory::Error, %r{Auth0: GET /users/u1 gave 500})
  end
end
