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

## Code references

The dashboard shows where the code uses each flag (`GET /references`). In production the source
code is usually not on the server, so make the references at build time:

```bash
npx benchdog refs --flags flags.json --path app --path lib --json > benchdog-refs.json
```

Then give them to the API, as an object or as an async function that reads them at request time:

```ts
createAdminApi({
  // ...
  references: async () => JSON.parse(await readFile('benchdog-refs.json', 'utf8')),
})
```

Without the `references` option, `GET /references` gives `404`, and the dashboard shows that
references are not configured.
