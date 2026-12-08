# @benchdog-ts/remix

Benchdog for Remix and React Router: a loader and an action for the admin API.

```ts
export const { loader, action } = benchdog({
  store,
  environments,
  authenticate,
  roleFor,
  basePath: '/benchdog/api',
})
```

It passes the same HTTP contract as every other Benchdog host. See the [guide](https://ember-workbench.dev/benchdog/guide/).

## Authz

`@benchdog-ts/remix/authz` adds Benchdog Authz checks (RBAC and ABAC for your own resources) to
this host. It needs `@benchdog-ts/authz` (an optional peer dependency) and an engine. A request
with no principal gets 401, and a decision that does not allow gets 403 with
`{ "error": "forbidden", "reason": ..., "policy": ... }`. Every host adapter passes the same
contract (`authzHostContract` in `packages/authz-tests`).
