import { MemoryStore, createBenchdog } from '@benchdog-ts/core'
import { storeContract } from '@benchdog-ts/store-tests'
import { Redis } from 'ioredis'
import { createClient } from 'redis'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  RedisChangeFeed,
  cachedStore,
  fromIoredis,
  fromNodeRedis,
  ioredisSubscriber,
  nodeRedisSubscriber,
} from '../../src/index.js'
import type { RedisConnection, RedisSubscriber } from '../../src/index.js'

const url = process.env.BENCHDOG_TEST_REDIS_URL
if (!url)
  throw new Error('Set BENCHDOG_TEST_REDIS_URL to run these tests (CONTRIBUTING.md, "Databases").')

const run = `test-${Date.now().toString(36)}`

const ioredis = new Redis(url)
const ioredisSub = new Redis(url)
const nodeRedis = createClient({ url })
const nodeRedisSub = nodeRedis.duplicate()

beforeAll(async () => {
  await Promise.all([nodeRedis.connect(), nodeRedisSub.connect()])
})
afterAll(async () => {
  ioredis.disconnect()
  ioredisSub.disconnect()
  await Promise.all([nodeRedis.close(), nodeRedisSub.close()])
})

const clients: [string, () => RedisConnection, () => RedisSubscriber][] = [
  ['ioredis', () => fromIoredis(ioredis), () => ioredisSubscriber(ioredisSub)],
  ['node-redis', () => fromNodeRedis(nodeRedis), () => nodeRedisSubscriber(nodeRedisSub)],
]

for (const [name, connection, subscriber] of clients) {
  storeContract(`cachedStore on ${name}`, () =>
    cachedStore(new MemoryStore(), connection(), { prefix: `${run}:${name}` }),
  )

  describe(`RedisChangeFeed on ${name}`, () => {
    it('loads a client again after a write in another process', async () => {
      const store = new MemoryStore()
      const channel = `${run}:${name}:changes`
      const writer = cachedStore(store, connection(), {
        prefix: `${run}:${name}:feed`,
        feed: new RedisChangeFeed(connection(), subscriber(), { channel }),
      })
      const feed = new RedisChangeFeed(connection(), subscriber(), { channel })
      const benchdog = createBenchdog({
        store: cachedStore(store, connection(), { prefix: `${run}:${name}:feed` }),
        environment: 'production',
        feed,
      })
      await benchdog.ready()
      await feed.ready()
      const changed = new Promise<void>(resolve => benchdog.onChange(resolve))
      await writer.write(
        'production',
        { kind: 'putFlag', flag: { key: 'a', gates: { boolean: true } } },
        { actor: { id: 'user:1' }, source: 'api' },
      )
      await changed
      expect(benchdog.details('a').value).toBe(true)
      benchdog.close()
    })
  })
}
