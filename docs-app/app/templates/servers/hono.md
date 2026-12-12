# Hono

The admin API on Hono, on Node, Bun, Deno, Cloudflare Workers and Vercel Edge. Give the mount path as `basePath`.

```ts
import { benchdog } from '@benchdog-ts/hono'

app.all(
  '/benchdog/api/*',
  benchdog({ store, environments, authenticate, roleFor, basePath: '/benchdog/api' }),
)
```

The options are the same on each host: see [Express](/servers/express.md#options).
