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

It passes the same HTTP contract as every other Benchdog host. See the [guide](https://joegaudet.com/benchdog/guide/).
