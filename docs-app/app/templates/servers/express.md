# Express

Mount the admin API and the dashboard.

```ts
import express from 'express'
import { dashboardDir } from '@benchdog-ts/dashboard'
import { benchdog } from '@benchdog-ts/express'

app.use(
  '/benchdog/api',
  benchdog({
    store,
    environments: [{ name: 'staging', promotesTo: 'production' }, { name: 'production' }],
    authenticate: request => currentUser(request),
    roleFor: (user, environment) => (user.isAdmin ? 'admin' : 'viewer'),
    actorFor: (request, user) => (user ? { id: `user:${user.id}` } : undefined),
  }),
)
app.use('/benchdog', express.static(dashboardDir))
```

## Options

| Option         | Value                                                            |
| -------------- | ---------------------------------------------------------------- |
| `store`        | The [store](/servers/prisma.md).                                 |
| `environments` | The names, with `promotesTo` and `protected`.                    |
| `authenticate` | The signed-in user of a request, or `null`.                      |
| `roleFor`      | The role of the user in an environment, or `null` for no access. |
| `actorFor`     | Optional. The actor for `GET /client`.                           |

## Roles

The roles are `viewer`, `editor`, `approver` and `admin`. Each write needs a reason. Send the
`ETag` from a read as `If-Match`, so a write does not undo a change by another user.

## The other hosts

The admin API is the same on [Hono](/servers/hono.md), [Fastify](/servers/fastify.md),
[Next.js](/servers/next.md), [Remix](/servers/remix.md) and [NestJS](/servers/nestjs.md). Each
host passes the same HTTP contract.
