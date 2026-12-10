# @benchdog-ts/redis

A shared cache and a change feed for [Benchdog](https://ember-workbench.dev/benchdog/) on Redis or
Valkey, with ioredis or node-redis.

```ts
import { Redis } from 'ioredis'
import { createBenchdog } from '@benchdog-ts/core'
import { RedisChangeFeed, cachedStore, fromIoredis, ioredisSubscriber } from '@benchdog-ts/redis'

const redis = new Redis(process.env.REDIS_URL)
const feed = new RedisChangeFeed(fromIoredis(redis), ioredisSubscriber(redis.duplicate()))
const store = cachedStore(new PrismaStore(prisma), fromIoredis(redis), { feed })

const benchdog = createBenchdog({ store, environment: 'production', feed })
```

- Each process keeps the flag set in memory. A read does no I/O.
- `cachedStore` keeps one copy in Redis, so a process that starts reads Redis, not the database.
- A write publishes on the feed. Each process then loads the flag set again.

For node-redis, use `fromNodeRedis(client)` and `nodeRedisSubscriber(client.duplicate())`.
