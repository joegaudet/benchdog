# @benchdog-ts/fastify

Benchdog for Fastify: the admin API as a plugin.

```ts
await app.register(benchdog, {
  store,
  environments,
  authenticate,
  roleFor,
  prefix: '/benchdog/api',
})
```

It passes the same HTTP contract as every other Benchdog host. See the [guide](https://joegaudet.com/benchdog/guide/).
