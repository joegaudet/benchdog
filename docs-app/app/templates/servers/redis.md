# Redis

With more than one process, put Redis in front of the store and use its pub/sub as the change
feed.

```ts
import { Redis } from 'ioredis'
import { RedisChangeFeed, cachedStore, fromIoredis, ioredisSubscriber } from '@benchdog-ts/redis'

const redis = new Redis(process.env.REDIS_URL)
const feed = new RedisChangeFeed(fromIoredis(redis), ioredisSubscriber(redis.duplicate()))
const store = cachedStore(new PrismaStore(prisma), fromIoredis(redis), { feed })
const flagsClient = createBenchdog({ store, environment: 'production', flags, feed })
```

Give the same `feed` to the admin API. Then each write tells every process, and each client loads
the flag set again.

## node-redis

With the `redis` package, use `fromNodeRedis` and `nodeRedisSubscriber` in place of the ioredis
functions.

## Serverless

In serverless functions with no long connection, use `pollIntervalMs` in place of a feed.

```ts
const flagsClient = createBenchdog({
  store,
  environment: 'production',
  flags,
  pollIntervalMs: 30_000,
})
```
