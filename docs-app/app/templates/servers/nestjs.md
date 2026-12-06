# NestJS

`useBenchdog` mounts the admin API on a Nest app on the Express platform.

```ts
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { useBenchdog } from '@benchdog-ts/nestjs'

const app = await NestFactory.create<NestExpressApplication>(AppModule)
useBenchdog(app, '/benchdog/api', { store, environments, authenticate, roleFor })
```

A route guard needs legacy decorators, and the packages use none. Thus there is no route guard until
a Nest user asks for one.

The options are the same on each host:

- `store`: the [store](/servers/prisma.md).
- `environments`: the names, with `promotesTo` and `protected`.
- `authenticate`: the signed-in user of a request, or `null`.
- `roleFor`: the role of the user in an environment, or `null` for no access.
- `actorFor`: the actor for `GET /client` (optional).

Each host passes the same HTTP contract.
