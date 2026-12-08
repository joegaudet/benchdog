# @benchdog-ts/express

[Benchdog](https://ember-workbench.dev/benchdog/) for Express and plain Node.

```ts
import express from 'express'
import { benchdog } from '@benchdog-ts/express'

const app = express()
app.use('/benchdog/api', benchdog({ store, environments, authenticate, roleFor }))
```

It works before or after `express.json()`, and it streams `GET /stream` (server-sent events).
For a plain `http` server, use `toNodeHandler(createAdminApi(...))`.

## Authz

`@benchdog-ts/express/authz` adds Benchdog Authz checks (RBAC and ABAC for your own resources) to
this host. It needs `@benchdog-ts/authz` (an optional peer dependency) and an engine. A request
with no principal gets 401, and a decision that does not allow gets 403 with
`{ "error": "forbidden", "reason": ..., "policy": ... }`. Every host adapter passes the same
contract (`authzHostContract` in `packages/authz-tests`).
