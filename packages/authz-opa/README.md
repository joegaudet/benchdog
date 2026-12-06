# @benchdog-ts/authz-opa

The [Open Policy Agent](https://www.openpolicyagent.org/) engine for `@benchdog-ts/authz`. It
uses the OPA HTTP API.

```ts
import { createAuthz } from '@benchdog-ts/authz'
import { opaEngine } from '@benchdog-ts/authz-opa'

const authz = createAuthz({ engine: opaEngine(policy, { url: 'http://127.0.0.1:8181' }) })
```

The engine makes a Rego package (default `benchdog.authz`) from the policy, and puts it on the
server with `PUT /v1/policies`. When a bundle loads your policies, write the package with
`regoModule(policy, 'benchdog.authz')`, put it in the bundle, and set `upload: false`.

- A check reads `decision` in the package (SPEC section 11.5).
- A plan reads `rows` (the rules and roles that can match, in decision order). Then it asks OPA
  for a partial evaluation (`POST /v1/compile`) of each rule condition, with `input.resource`
  unknown, and turns the result into a query plan (SPEC section 11.7). When OPA gives a result
  that the plan grammar cannot hold, `plan` throws `UnsupportedPlanError`.

The engine needs no grant sync. The core gives the engine the effective roles of the principal
(ADR 0104), so the policy is the only data, and it is in the module.

It passes every vector in `spec/vectors/authz` against OPA 1.23.
