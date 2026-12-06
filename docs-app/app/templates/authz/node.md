# Node quick start

Each Node host has an `./authz` subpath: Express, Fastify, Hono, NestJS, Next.js and Remix. They
all pass the same contract (`authzHostContract`): 401 with no principal, 403 with
`{ "error": "forbidden", "reason": ..., "policy": ... }` when the decision does not allow.

```bash
pnpm add @benchdog-ts/authz @benchdog-ts/identity-oidc
```

## Express

```ts
import { MemoryGrantStore, createAuthz, memoryEngine } from '@benchdog-ts/authz'
import { authz, can, scope } from '@benchdog-ts/express/authz'
import { bearerToken, oidcIdentity } from '@benchdog-ts/identity-oidc'

const identity = oidcIdentity({ issuer: 'https://id.example.com/', audience: 'api' })
const checks = createAuthz({ engine: memoryEngine(policy), grants: new MemoryGrantStore() })

app.use(
  authz({
    authz: checks,
    principal: req =>
      identity.principalFrom({ token: bearerToken(req.get('authorization')) ?? '' }),
  }),
)
app.get(
  '/invoices/:id',
  can('read', req => invoiceResource(req.params.id)),
  show,
)
app.get('/invoices', async (req, res) => {
  const plan = await scope(req, 'read', 'invoice')
  res.json(await prisma.invoice.findMany({ where: planToPrismaWhere(plan, fields) }))
})
```

## The other hosts

- Fastify and Hono: the same `authz`, `can`, `scope` and `requirePrincipal`.
- NestJS: `AuthzGuard`, with the `@Can(action, resource)` and `@Authenticated()` decorators.
- Next.js: `nextAuthz(options)` gives `can` for route handlers
  (`export const GET = can('read', (req, { params }) => invoice(params.id), handler)`). In a
  server action, read the principal with your auth library and call `requireCan`.
- Remix and React Router: `remixAuthz(options)` gives `requireCan(request, action, resource)` for
  loaders and actions. It throws a 401 or 403 `Response`.

## Workers

A job runs as the principal that made it. Put the principal in the job, and check again in the
worker.
