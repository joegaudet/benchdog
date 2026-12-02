# Hono

The admin API on Hono, on Node, Bun, Deno, Cloudflare Workers and Vercel Edge. Give the mount path as `basePath`.

```ts
import { benchdog } from '@benchdog-ts/hono'

app.all(
  '/benchdog/api/*',
  benchdog({ store, environments, authenticate, roleFor, basePath: '/benchdog/api' }),
)
```

The options are the same on each host:

- `store`: the [store](/servers/prisma.md).
- `environments`: the names, with `promotesTo` and `protected`.
- `authenticate`: the signed-in user of a request, or `null`.
- `roleFor`: the role of the user in an environment, or `null` for no access.
- `actorFor`: the actor for `GET /client` (optional).

Each host passes the same HTTP contract.
