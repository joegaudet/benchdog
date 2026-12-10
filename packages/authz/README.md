# @benchdog-ts/authz

RBAC and ABAC for the host application: "can this user do this action on this resource". It is
part of [Benchdog](https://ember-workbench.dev/benchdog/). It does not do the login and it does not
make tokens. Identity comes from the auth library of the host. Decisions come from a policy
engine (Casbin, Cerbos, OPA or OpenFGA) behind one port.

```ts
import { MemoryGrantStore, createAuthz, memoryEngine } from '@benchdog-ts/authz'
import type { Policy } from '@benchdog-ts/authz'

const policy: Policy = {
  roles: {
    viewer: { permissions: ['invoice.read'] },
    accountant: { permissions: ['invoice.*'] },
  },
  rules: [
    {
      name: 'freeze-window',
      effect: 'deny',
      permissions: ['invoice.approve'],
      when: { eq: [{ ref: 'context.freeze' }, true] },
    },
  ],
}

const authz = createAuthz({ engine: memoryEngine(policy), grants: new MemoryGrantStore() })

await authz.can(principal, 'approve', { kind: 'invoice', id: '42', attributes: {} })
// { allow: true, reason: 'ALLOW', policy: 'role:accountant' }

await authz.scope(principal, 'read', 'invoice') // a QueryPlan for an ORM adapter
```

## What is in it

- The types of SPEC section 11: `Principal`, `Resource`, `Policy`, `Grant`, `Decision`,
  `QueryPlan`.
- `createAuthz`: merges the claim roles with the store grants (deny wins), calls the engine, and
  fails closed (`ERROR`) when the engine fails. `onDecision` gets each decision for the audit and
  log sinks.
- `memoryEngine`: the reference engine, in process, with no library.
- `MemoryGrantStore`, `effectiveRoles`, `evaluatePlan` and the condition evaluator.

It passes every vector in `spec/vectors/authz`.
