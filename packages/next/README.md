# @benchdog-ts/next

Benchdog for Next.js: route handlers for the admin API.

```ts
export const { GET, POST, PUT, DELETE } = benchdog({
  store,
  environments,
  authenticate,
  roleFor,
  basePath: '/benchdog/api',
})
export const dynamic = 'force-dynamic'
```

It passes the same HTTP contract as every other Benchdog host. See the [guide](https://joegaudet.com/benchdog/guide/).
