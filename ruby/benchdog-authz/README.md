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
