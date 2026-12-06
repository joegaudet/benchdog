# Engines

An engine makes the decision. Each engine passes the same vectors (`spec/vectors/authz`), so you
can change the engine and keep the policy.

| Engine  | Package (TS)                 | Ruby               | Python          | Plan with resource conditions |
| ------- | ---------------------------- | ------------------ | --------------- | ----------------------------- |
| Memory  | `@benchdog-ts/authz`         | `MemoryEngine`     | `memory_engine` | Yes                           |
| Casbin  | `@benchdog-ts/authz-casbin`  | `Engines::Casbin`  | `CasbinEngine`  | Yes                           |
| OPA     | `@benchdog-ts/authz-opa`     | `Engines::Opa`     | `OpaEngine`     | Yes (partial evaluation)      |
| Cerbos  | `@benchdog-ts/authz-cerbos`  | `Engines::Cerbos`  | `CerbosEngine`  | Yes (PlanResources)           |
| OpenFGA | `@benchdog-ts/authz-openfga` | `Engines::OpenFga` | `OpenFgaEngine` | No                            |

## OPA

The adapter writes the policy as a Rego module, and uploads it. A plan uses `/v1/compile`
(partial evaluation), and the adapter turns the result into a condition.

## Cerbos

`cerbosPolicies(policy)` gives the resource policies. Write them to the policy directory of
Cerbos. A plan uses PlanResources.

## OpenFGA

`syncOpenFga(policy, options)` writes the model and the policy tuples, and gives the model id.
The roles of the principal go to each check as contextual tuples. OpenFGA cannot report the rule
that decided, so a decision has no `policy`. ListObjects gives only ids, so a plan cannot hold a
rule that reads the resource: then `plan` throws `UnsupportedPlanError`, and you check each
record with `can`.

## Casbin

The adapter makes a Casbin model and the policy rows. Casbin runs in process.
