# @benchdog-ts/express

[Benchdog](https://joegaudet.com/benchdog/) for Express and plain Node.

```ts
import express from 'express'
import { benchdog } from '@benchdog-ts/express'

const app = express()
app.use('/benchdog/api', benchdog({ store, environments, authenticate, roleFor }))
```

It works before or after `express.json()`, and it streams `GET /stream` (server-sent events).
For a plain `http` server, use `toNodeHandler(createAdminApi(...))`.
