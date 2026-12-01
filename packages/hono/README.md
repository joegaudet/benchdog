# @benchdog-ts/hono

Benchdog for Hono: the admin API on Node, Bun, Deno, Cloudflare Workers and Vercel Edge.

```ts
app.all(
  '/benchdog/api/*',
  benchdog({ store, environments, authenticate, roleFor, basePath: '/benchdog/api' }),
)
```

It passes the same HTTP contract as every other Benchdog host. See the [guide](https://joegaudet.com/benchdog/guide/).
