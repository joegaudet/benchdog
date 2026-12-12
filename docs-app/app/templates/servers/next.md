# Next.js

Route handlers for the admin API. Put them in a catch-all route, for example
`app/benchdog/api/[...path]/route.ts`. Give the mount path as `basePath`.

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

The options are the same on each host: see [Express](/servers/express.md#options).
