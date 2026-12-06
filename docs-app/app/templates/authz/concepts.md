# Authz concepts

Benchdog Authz gives RBAC and ABAC checks to your app: "can this user do this action on this
resource?". It does not do the login, and it does not make tokens. The identity comes from the
auth library of your app. The decision comes from a policy engine behind one port.

## The parts

- A **principal** is the user or the service that asks. It has an `id`, a `kind` (`user` or
  `service`), an optional `tenant`, `roles` and `attributes`.
- A **resource** is the thing that the principal acts on. It has a `kind`, an optional `id`
  and `tenant`, and `attributes`.
- A **permission** is `<kind>.<action>`, for example `invoice.approve`. A pattern can end in
  `*`: `invoice.*` matches each invoice action.
- A **role** has a list of permission patterns. The policy has the code roles. The store can add
  roles or replace a code role.
- A **grant** gives a role to a subject, in a tenant or in all tenants. A deny grant takes the
  role away. The roles of the token (the claims) and the grants of the store merge: deny wins.
- A **rule** allows or denies permissions when its condition is true. A condition reads
  `principal.*`, `resource.*` and `context.*` (SPEC 11.3). A missing value is `null`.

## The decision

The order is: a deny rule, then a role, then a permission of the principal, then an allow rule.
The first match decides. With no match, the reason is `NO_MATCH`. When the engine fails, the
reason is `ERROR` and the decision does not allow (fail closed).

```ts
import { MemoryGrantStore, createAuthz, memoryEngine } from '@benchdog-ts/authz'

const authz = createAuthz({ engine: memoryEngine(policy), grants: new MemoryGrantStore() })
await authz.can(principal, 'approve', { kind: 'invoice', id: '42', attributes: {} })
// { allow: true, reason: 'ALLOW', policy: 'role:accountant' }
```

`authz.explain` gives the trace: each step, and the one that matched.

## Query plans

A list route cannot check each row. `authz.scope(principal, 'read', 'invoice')` gives a plan:
`always`, `never`, or a condition on the resource. An ORM adapter turns the condition into a
`where` filter. See [Stores and filters](stores.md).

## The UI does not enforce

The front ends show or hide controls from the decisions of the server. The server checks each
request again.
