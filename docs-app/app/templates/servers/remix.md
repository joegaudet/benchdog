# Remix

A loader and an action for the admin API, for Remix and React Router. Put them in a splat route.
Give the mount path as `basePath`.

```ts
import { benchdog } from '@benchdog-ts/remix'

export const { loader, action } = benchdog({
  store,
  environments,
  authenticate,
  roleFor,
  basePath: '/benchdog/api',
})
```

The options are the same on each host: see [Express](/servers/express.md#options).
