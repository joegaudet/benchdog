# frozen_string_literal: true

require "openssl"
require "stringio"
require "benchdog/authz/directory"

# The WorkOS Directory Sync webhook, as packages/directory-workos tests `directorySyncWebhook`.
# The spec signs each payload as WorkOS does: `t=<ms>, v1=<HMAC-SHA256 of "<ms>.<payload>">`.
RSpec.describe Benchdog::Authz::Directory::WorkosWebhook do
  subject(:hook) { described_class.new(secret: secret, store: store, group_roles: { "Finance" => "accountant" }) }

  let(:secret) { "whsec_test" }
  let(:store) { Benchdog::Authz::MemoryGrantStore.new }
  let(:added) do
    { "directory_id" => "dir_1", "organization_id" => "org_1", "user" => { "id" => "du_1", "email" => "ana@x.com" },
      "group" => { "id" => "g1", "name" => "Finance" } }
  end

  def sign(payload, time = (Time.now.to_f * 1000).to_i)
    "t=#{time}, v1=#{OpenSSL::HMAC.hexdigest('SHA256', secret, "#{time}.#{payload}")}"
  end

  def event(name, data)
    JSON.generate({ "id" => "evt_1", "event" => name, "data" => data, "created_at" => Time.now.utc.iso8601 })
  end

  def post(body, signature = sign(body))
    hook.call({ "REQUEST_METHOD" => "POST", "HTTP_WORKOS_SIGNATURE" => signature, "rack.input" => StringIO.new(body) })
  end

  it "grants the role of a group when a user joins it, and revokes it when the user leaves" do
    status, headers, body = post(event("dsync.group.user_added", added))
    expect([status, headers, body]).to eq([200, { "content-type" => "application/json" }, ['{"received":true}']])
    expect(store.grants_for("du_1")).to eq([{ "subject" => "du_1", "role" => "accountant", "tenant" => "org_1" }])
    expect(store.audit_log[0]).to include("actor" => { "id" => "scim:workos" }, "source" => "external",
                                          "reason" => "Directory Sync")
    post(event("dsync.group.user_removed", added))
    expect(store.grants_for("du_1")).to eq([])
  end

  it "revokes all the grants of a deleted user in the organization, and ignores a group with no role" do
    post(event("dsync.group.user_added", added))
    post(event("dsync.group.user_added", added.merge("group" => { "id" => "g2", "name" => "Other" })))
    store.grant({ "subject" => "du_1", "role" => "viewer", "tenant" => "org_2" })
    expect(store.grants_for("du_1").size).to eq(2)
    post(event("dsync.user.deleted", { "id" => "du_1", "directory_id" => "dir_1", "organization_id" => "org_1" }))
    expect(store.grants_for("du_1")).to eq([{ "subject" => "du_1", "role" => "viewer", "tenant" => "org_2" }])
  end

  it "gives the grant to the subject from subject_of" do
    hook = described_class.new(secret: secret, store: store, group_roles: { "Finance" => "accountant" },
                               subject_of: ->(user) { "user:#{user['email']}" })
    payload = event("dsync.group.user_added", added)
    expect(hook.handle(payload, sign(payload))).to eq([200, { "received" => true }])
    expect(store.list).to eq([{ "subject" => "user:ana@x.com", "role" => "accountant", "tenant" => "org_1" }])
  end

  it "refuses a request with a bad signature (401), and changes nothing" do
    body = event("dsync.group.user_added", added)
    expect(post(body, "t=1, v1=00")[0]).to eq(401)
    expect(hook.handle(body, nil)).to eq([401, { "error" => "invalid signature" }])
    expect(hook.handle(body, sign(body, ((Time.now.to_f - 600) * 1000).to_i))[0]).to eq(401)
    expect(store.list).to eq([])
  end

  it "tells the host to add the workos gem when the gem is not there" do
    allow(described_class).to receive(:require).with("workos").and_raise(LoadError, "cannot load such file -- workos")
    expect { described_class.load_gem }.to raise_error(LoadError, /needs the workos gem/)
  end
end
