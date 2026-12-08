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

It passes the same HTTP contract as every other Benchdog host. See the [guide](https://ember-workbench.dev/benchdog/guide/).

## Authz

`@benchdog-ts/next/authz` adds Benchdog Authz checks (RBAC and ABAC for your own resources) to
this host. It needs `@benchdog-ts/authz` (an optional peer dependency) and an engine. A request
with no principal gets 401, and a decision that does not allow gets 403 with
`{ "error": "forbidden", "reason": ..., "policy": ... }`. Every host adapter passes the same
contract (`authzHostContract` in `packages/authz-tests`).
