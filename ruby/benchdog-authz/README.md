# benchdog-authz

RBAC and ABAC for your Ruby app (Benchdog Authz). It is the Ruby core of SPEC section 11, and it
passes the same vectors as the TypeScript and Python cores (`spec/vectors/authz`).

```ruby
require "benchdog/authz"

policy = {
  "roles" => { "viewer" => { "permissions" => ["invoice.read"] } },
  "rules" => [{ "name" => "freeze", "effect" => "deny", "permissions" => ["invoice.approve"],
                "when" => { "eq" => [{ "ref" => "context.freeze" }, true] } }]
}
authz = Benchdog::Authz.create(engine: Benchdog::Authz::MemoryEngine.new(policy),
                               grants: Benchdog::Authz::MemoryGrantStore.new)

principal = Benchdog::Authz::Claims.map("auth0", claims) # claims that your library checked
authz.can(principal, "read", { "kind" => "invoice", "id" => "42", "attributes" => {} })
# => { "allow" => true, "reason" => "ALLOW", "policy" => "role:viewer" }
```

- `can`, `can_many`, `scope` (a query plan) and `principal_for` (the effective roles).
- `Benchdog::Authz::Claims.map(idp, claims, config)` for oidc, auth0, clerk, workos, supabase and
  firebase. The gem does not check tokens: your auth library does.
- `MemoryGrantStore` keeps grants, roles and the authz audit chain (SPEC 11.10).
- `Benchdog::Authz::Filter.build(plan, fields, builder)` turns a plan into the filter of an ORM.
  `benchdog-rails` gives the ActiveRecord builder.

## Engines

An engine has `check`, `check_many` and `plan`, as `MemoryEngine` has. Each engine passes the
`decide` and `plan` vectors. Require only the engine that you use. The Cerbos, OPA and OpenFGA
engines use the HTTP API of the server with `net/http`, so they add no gem.

### OPA

```ruby
require "benchdog/authz/engines/opa"

engine = Benchdog::Authz::OpaEngine.new(policy, url: "http://127.0.0.1:8181")
```

The engine makes a Rego package from the policy (`Benchdog::Authz::Opa.rego_module`) and puts it
on the server with `PUT /v1/policies` before the first request. Set `upload: false` when a
bundle loads the module. `package_name` sets the package (default `benchdog.authz`), and
`headers` adds headers (for example `Authorization`). A plan uses the OPA partial evaluation
(`/v1/compile`).

### Cerbos

```ruby
require "benchdog/authz/engines/cerbos"

decision, explain = Benchdog::Authz::Cerbos.policies(policy, resource_kind: "benchdog")
# Write the two documents as JSON files in the policy directory of Cerbos.
engine = Benchdog::Authz::CerbosEngine.new(url: "http://127.0.0.1:3592", resource_kind: "benchdog")
engine.loaded?(principal) # => true when Cerbos has the policies
```

The engine does not write policies. Each Benchdog kind uses the one Cerbos resource kind. The
adapter uses attribute names with the `bd_` prefix (`Benchdog::Authz::Cerbos::RESERVED`). Do not
use these names in your attributes.

### OpenFGA

```ruby
require "benchdog/authz/engines/openfga"

synced = Benchdog::Authz::OpenFga.sync(policy, url: "http://127.0.0.1:8080", store_id: store_id)
engine = Benchdog::Authz::OpenFgaEngine.new(url: "http://127.0.0.1:8080", store_id: store_id,
                                            model_id: synced["model_id"])
```

`sync` writes the model and the policy tuples, and deletes the old policy tuples. Do it again
when the policy changes. OpenFGA cannot tell which rule decided, so a decision has no `policy`.
A plan is `always` or `never`. When a rule that reads the resource can change the result, `plan`
raises `UnsupportedPlanError`.

### Casbin

```ruby
# Gemfile: gem "casbin-ruby", "~> 1.1"
require "benchdog/authz/engines/casbin"

engine = Benchdog::Authz::CasbinEngine.new(policy)
```

The engine runs the Casbin model in process with the `casbin-ruby` gem. The gem is not a
dependency of `benchdog-authz`: add it to your Gemfile. The engine does not log decisions.

### Tests

`bundle exec rspec` runs the specs that need no server. `bin/services` runs the specs that need
a server. Set the URL of each server that you have:

```bash
BENCHDOG_TEST_OPA_URL=http://127.0.0.1:18181 \
BENCHDOG_TEST_CERBOS_URL=http://127.0.0.1:13592 \
BENCHDOG_TEST_CERBOS_POLICIES=/path/to/packages/authz-cerbos/policies \
BENCHDOG_TEST_OPENFGA_URL=http://127.0.0.1:18080 \
bin/services
```

`scripts/authz-services.sh` at the root starts the servers.

## Directory

A directory adapter manages the users in the IdP (decision 12). Benchdog keeps no user table:
each call goes to the management API of the IdP. Generic OIDC has no directory API.

```ruby
require "benchdog/authz/directory"

directory = Benchdog::Authz::Directory::Auth0.new(
  domain: "acme.us.auth0.com", client_id: "...", client_secret: "...",
  connection: "Username-Password-Authentication",
  send_invite: ->(email, link) { InviteMailer.invite(email, link).deliver_later }
)

directory.list(query: "ana", limit: 50)      # => { "users" => [...], "next" => "1" }
directory.get("auth0|1")                      # => { "id" => "auth0|1", "email" => ..., "blocked" => false }
directory.invite(email: "bo@example.com")     # => { "id" => "auth0|2" }
directory.block("auth0|2")
directory.unblock("auth0|2")
directory.set_idp_roles("auth0|2", ["viewer"], "org_1")
directory.remove("auth0|2")
```

Each adapter has the same methods. A user is a hash with string keys: `id`, and `email`,
`name`, `blocked`, `roles` and `tenant` when the IdP gives them. `get` gives `nil` for an
unknown user. Give the `next` value of `list` as `cursor` to get the next page. When the IdP
refuses a call, the adapter raises `Benchdog::Authz::Directory::Error`.

| Adapter | Options | Notes |
| --- | --- | --- |
| `Auth0` | `domain`, `client_id`, `client_secret`, `connection`, `send_invite` | The adapter keeps the Management API token until it expires. An invite makes the user and a password change ticket. |
| `Clerk` | `secret_key` | Roles are organization roles with the `org:` prefix. `set_idp_roles` needs a tenant and one role. |
| `Workos` | `api_key` | WorkOS has no user ban: `block` deactivates the organization memberships. `set_idp_roles` needs a tenant and one role. |
| `Supabase` | `url`, `service_role_key` | The roles and the tenant are in `app_metadata`. `list` filters by email on one page. |
| `Firebase` | `project_id`, `access_token`, `tenant_id`, `tenants`, `send_invite` | The Identity Toolkit REST API. The roles are the `roles` custom claim. |

The adapters use `net/http` and add no gem. Each adapter also takes `transport:`, a callable
`(method, url, headers, body)` that gives `[status, body]`. Use it to send the requests through
your own HTTP client, or to script the requests in a test.

### Firebase

There is no official Ruby Admin SDK, so the Firebase adapter uses the Identity Toolkit REST API.
Give `access_token:`, a callable that gives an OAuth 2 access token of a service account. For
example, with the googleauth gem:

```ruby
credentials = Google::Auth.get_application_default(["https://www.googleapis.com/auth/cloud-platform"])
directory = Benchdog::Authz::Directory::Firebase.new(
  project_id: "my-project",
  access_token: -> { credentials.fetch_access_token!["access_token"] }
)
```

Give `tenant_id:` to use one Identity Platform tenant for all the calls. With `tenants: true`,
the `tenant` of `invite` and `set_idp_roles` is an Identity Platform tenant. Without it, the
adapter does not use that tenant. `set_idp_roles` keeps the other custom claims.

### WorkOS Directory Sync

`WorkosWebhook` is a Rack app for WorkOS Directory Sync events. A user that joins a group in
`group_roles` gets the role in the organization of the directory. A user that leaves the group,
or that is deleted, loses it. Each change goes to the authz audit log, with the actor
`scim:workos` and the source `external`. A request with a bad signature gets 401 and changes
nothing.

```ruby
# Gemfile: gem "workos"
hook = Benchdog::Authz::Directory::WorkosWebhook.new(
  secret: ENV.fetch("WORKOS_WEBHOOK_SECRET"),
  store: grant_store,
  group_roles: { "Finance" => "accountant" },
  subject_of: ->(user) { user["id"] }          # optional: the grant subject of a directory user
)

# config/routes.rb
post "/webhooks/workos", to: hook
```

The webhook checks the `WorkOS-Signature` header with the `workos` gem. The gem is not a
dependency of `benchdog-authz`: add it to your Gemfile. Without Rack, call
`hook.handle(payload, signature)`. It gives the status and the JSON body.
