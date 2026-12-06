# @benchdog-ts/authz-casbin

The [Casbin](https://casbin.org/) engine for `@benchdog-ts/authz`. It is the default engine,
because it runs in process with no server.

```ts
import { createAuthz } from '@benchdog-ts/authz'
import { casbinEngine } from '@benchdog-ts/authz-casbin'

const authz = createAuthz({ engine: casbinEngine(policy) })
```

The default model (`defaultModelText`) has one policy row for each role permission and each
rule, in the decision order of SPEC section 11.5, and the priority effect. Casbin matches the
permission (`keyMatch`), the roles and the order. The ABAC conditions of the rules run in the
registered function `bdWhen`. The plan comes from the filtered policy rows.

It passes every vector in `spec/vectors/authz`.
