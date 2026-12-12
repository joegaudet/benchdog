# Fastify

The admin API is a Fastify plugin. Give the mount path as `prefix`.

```ts
import { benchdog } from '@benchdog-ts/fastify'

await app.register(benchdog, {
  store,
  environments,
  authenticate,
  roleFor,
  prefix: '/benchdog/api',
})
```

The options are the same on each host: see [Express](/servers/express.md#options).
