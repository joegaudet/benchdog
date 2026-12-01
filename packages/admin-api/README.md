# @benchdog-ts/admin-api

The [Benchdog](https://joegaudet.com/benchdog/) admin and client HTTP API (`spec/openapi.yaml`)
as one Fetch handler: `(request: Request) => Promise<Response>`. Express, plain Node, Hono,
Next.js route handlers and edge runtimes can all serve it. The Benchdog dashboard uses only this
API.

```ts
import { createAdminApi } from '@benchdog-ts/admin-api'

const handle = createAdminApi({
  store,
  environments: [{ name: 'staging', promotesTo: 'production' }, { name: 'production' }],
  authenticate: request => sessionUser(request), // your sign-in
  roleFor: (user, environment) => (user.admin ? 'admin' : 'viewer'),
  basePath: '/benchdog/api',
})
```

- Each write needs a reason, and goes into the audit log with the user and the source.
- `If-Match` with the `ETag` from a read stops a write over a change by another user.
- The flag validators are compiled from the spec's JSON Schemas at build time, so the handler
  runs where `new Function` is not allowed (Cloudflare Workers).
