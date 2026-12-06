# @benchdog-ts/authz-openfga

The [OpenFGA](https://openfga.dev/) engine for `@benchdog-ts/authz`. It uses the official
`@openfga/sdk`.

```ts
import { createAuthz } from '@benchdog-ts/authz'
import { openFgaEngine, syncOpenFga } from '@benchdog-ts/authz-openfga'

const url = 'http://127.0.0.1:8080'
// Run the sync when the policy changes (at deploy time, or when the dashboard edits a role).
const { modelId } = await syncOpenFga(policy, { url, storeId })

const authz = createAuthz({ engine: openFgaEngine({ url, storeId, modelId }) })
```

The default model (SPEC section 11.5) in OpenFGA:

- `role:<name>#assignee` is `granted` on the permission patterns of the role.
- Each rule is an object `rule:<n>`. `user:*` is `active` on it with a CEL condition (OpenFGA
  conditions). The rule is `granted` or `denied` on its permission patterns.
- A permission pattern is a `permission` object. A check gives the chain from the permission
  to the patterns that match it (`parent`), so `granted from parent` does the pattern match.
- The roles and the direct permissions of the principal are contextual tuples. The core gives
  the effective roles (ADR 0104), so the store needs no grant tuples. The sync writes only the
  policy tuples, and deletes the old ones.

Limits:

- OpenFGA cannot report the rule that decided. A decision has `allow` and `reason`, but no
  `policy` (SPEC section 11.5 allows this).
- OpenFGA has no partial evaluation, and `ListObjects` gives only object ids. A plan is
  `always` or `never` when the rules that read the resource cannot change the result.
  Otherwise `plan` throws `UnsupportedPlanError`, and the host must check each record. The plan
  vectors mark these cases (`unsupported: ["openfga"]`).

It passes every vector in `spec/vectors/authz` against OpenFGA v1.23.
