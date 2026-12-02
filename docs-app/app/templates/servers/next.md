# Next.js

Route handlers for the admin API. Put them in a catch-all route, for example `app/benchdog/api/[...path]/route.ts`, and give the mount path as `basePath`.

```ts
import { benchdog } from '@benchdog-ts/next'

export const { GET, POST, PUT, DELETE } = benchdog({
  store,
  environments,
  authenticate,
  roleFor,
  basePath: '/benchdog/api',
})
export const dynamic = 'force-dynamic'
```

The options are the same on each host:

- `store`: the [store](/servers/prisma.md).
- `environments`: the names, with `promotesTo` and `protected`.
- `authenticate`: the signed-in user of a request, or `null`.
- `roleFor`: the role of the user in an environment, or `null` for no access.
- `actorFor`: the actor for `GET /client` (optional).

Each host passes the same HTTP contract.
