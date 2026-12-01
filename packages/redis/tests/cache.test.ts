import { MemoryStore, createBenchdog } from '@benchdog-ts/core'
import type { AuditInput } from '@benchdog-ts/core'
import { storeContract } from '@benchdog-ts/store-tests'
import { describe, expect, it } from 'vitest'

import { RedisChangeFeed, cachedStore } from '../src/index.js'
import { FakeRedis } from './fake-redis.js'

const who: AuditInput = { actor: { id: 'user:1' }, source: 'api' }

storeContract('cachedStore(MemoryStore, Redis)', () =>
  cachedStore(new MemoryStore(), new FakeRedis()),
)

describe('cachedStore', () => {
  it('reads the store once, then reads Redis', async () => {
    const store = new MemoryStore()
    let loads = 0
    const load = store.load.bind(store)
    store.load = env => (loads++, load(env))
    const redis = new FakeRedis()
    const cached = cachedStore(store, redis)

    await cached.load('production')
    await cached.load('production')
    await cached.load('production')
    expect(loads).toBe(1)
  })

  it('a write makes the next read go to the store', async () => {
    const redis = new FakeRedis()
    const cached = cachedStore(new MemoryStore(), redis)
    await cached.load('production')
    await cached.write('production', { kind: 'putFlag', flag: { key: 'a' } }, who)
    expect(Object.keys((await cached.load('production')).flags)).toEqual(['a'])
  })

  it('does not use a set that a slow reader cached after a write', async () => {
    const store = new MemoryStore()
    const redis = new FakeRedis()
    const cached = cachedStore(store, redis, { prefix: 'bd' })
    await cached.write('production', { kind: 'putFlag', flag: { key: 'old' } }, who)
    const stale = await cached.load('production')

    await cached.write('production', { kind: 'putFlag', flag: { key: 'new' } }, who)
    // A slow reader puts the old set back after the write.
    redis.data.set('bd:set:production', JSON.stringify({ token: 'old', set: stale }))

    expect(Object.keys((await cached.load('production')).flags).sort()).toEqual(['new', 'old'])
  })

  it('keeps using the cache after two writes finish out of order', async () => {
    const store = new MemoryStore()
    const redis = new FakeRedis()
    const cached = cachedStore(store, redis)
    // The first write is slow between its commit and its Redis update, so the second write
    // updates Redis first.
    let release!: () => void
    const gate = new Promise<void>(resolve => (release = resolve))
    const set = redis.set.bind(redis)
    let delayed = false
    redis.set = async (key, value, options) => {
      if (!delayed && !key.includes(':set:')) {
        delayed = true
        await gate
      }
      return set(key, value, options)
    }
    const first = cached.write('production', { kind: 'putFlag', flag: { key: 'a' } }, who)
    await new Promise(resolve => setTimeout(resolve, 0))
    await cached.write('production', { kind: 'putFlag', flag: { key: 'b' } }, who)
    release()
    await first

    let loads = 0
    const load = store.load.bind(store)
    store.load = env => (loads++, load(env))
    expect(Object.keys((await cached.load('production')).flags).sort()).toEqual(['a', 'b'])
    await cached.load('production')
    expect(loads).toBe(1)
  })

  it('shares the cache between two processes', async () => {
    const store = new MemoryStore()
    const redis = new FakeRedis()
    const a = cachedStore(store, redis)
    const b = cachedStore(store, redis)
    await a.write('production', { kind: 'putFlag', flag: { key: 'x' } }, who)
    await a.load('production')
    redis.calls = []
    await b.load('production')
    expect(redis.calls).toEqual(['mget benchdog:set:production benchdog:token:production'])
  })
})

describe('RedisChangeFeed', () => {
  it('loads a client again after a write in another process', async () => {
    const store = new MemoryStore()
    const redis = new FakeRedis()
    const writer = cachedStore(store, redis, { feed: new RedisChangeFeed(redis, redis) })
    const benchdog = createBenchdog({
      store: cachedStore(store, redis),
      environment: 'production',
      feed: new RedisChangeFeed(redis, redis),
    })
    await benchdog.ready()
    await writer.write(
      'production',
      { kind: 'putFlag', flag: { key: 'a', gates: { boolean: true } } },
      who,
    )
    await benchdog.settled()
    expect(benchdog.details('a').value).toBe(true)
    benchdog.close()
  })

  it('tells only the listeners of the changed environment', async () => {
    const redis = new FakeRedis()
    const feed = new RedisChangeFeed(redis, redis)
    const seen: string[] = []
    feed.subscribe('production', () => seen.push('production'))
    feed.subscribe('staging', () => seen.push('staging'))
    await feed.publish('staging')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(seen).toEqual(['staging'])
  })
})
