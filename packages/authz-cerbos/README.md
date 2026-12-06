# @benchdog-ts/authz-cerbos

The [Cerbos](https://www.cerbos.dev/) engine for `@benchdog-ts/authz`. It uses the official
Cerbos client (`@cerbos/http` by default, or a `@cerbos/grpc` client that you give).

```ts
import { createAuthz } from '@benchdog-ts/authz'
import { cerbosEngine, cerbosPolicies } from '@benchdog-ts/authz-cerbos'

// Put these two documents in the Cerbos policy store (for example, JSON files in the disk store).
const [decision, explain] = cerbosPolicies(policy, { resourceKind: 'benchdog' })

const authz = createAuthz({
  engine: cerbosEngine({ url: 'http://127.0.0.1:3592', resourceKind: 'benchdog' }),
})
```

`cerbosPolicies` writes the default model (SPEC section 11.5) as two resource policies:

- The decision policy (resource `benchdog`). The permission `<kind>.<action>` is the Cerbos
  action `<kind>:<action>`, so `invoice.*` is the Cerbos wildcard `invoice:*`. Each role is a
  rule. The direct permissions of the principal are one rule. Each Benchdog rule is a rule with
  a CEL condition. A deny wins, as in Cerbos.
- The explain policy (resource `benchdog_explain`). Its one rule gives an output with the names
  of the rules, roles and permissions that match. The adapter uses it to report the rule that
  decided (SPEC section 11.5). The outputs of the decision policy cannot do this, because Cerbos
  stops at the first rule that decides.

A plan comes from `PlanResources`. The adapter turns the Cerbos plan into a query plan (SPEC
section 11.7). When Cerbos gives an operator that the plan grammar cannot hold, `plan` throws
`UnsupportedPlanError`.

Rules for the attributes:

- The adapter adds the attributes `bd_tenant`, `bd_has_id`, `bd_permissions`, `bd_permission`
  and `bd_context`. A host attribute must not use these names.
- An attribute name in a condition must be a CEL identifier (letters, digits and `_`).
- A kind must not contain `.` or `:`, and an action must not contain `:`.

The engine does not write policies and needs no grant sync: the core gives the engine the
effective roles (ADR 0104).

It passes every vector in `spec/vectors/authz` against Cerbos 0.58.
