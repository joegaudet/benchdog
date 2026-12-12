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

The options are the same on each host: see [Express](/servers/express.md#options).
