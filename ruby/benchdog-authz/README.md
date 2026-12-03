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

The engine adapters (Casbin, Cerbos, OPA, OpenFGA) come in a later phase.
