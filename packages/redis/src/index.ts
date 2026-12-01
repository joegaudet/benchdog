import type {
  AuditEntry,
  AuditInput,
  Change,
  ChangeFeed,
  FlagSet,
  FlagStore,
} from '@benchdog-ts/core'

/** The Redis commands that Benchdog uses. {@link fromIoredis} and {@link fromNodeRedis} make one. */
export interface RedisConnection {
  get(key: string): Promise<string | null>
  mget(keys: string[]): Promise<(string | null)[]>
  set(
    key: string,
    value: string,
    options?: { ttlSeconds?: number; onlyIfMissing?: boolean },
  ): Promise<unknown>
  del(key: string): Promise<unknown>
  publish(channel: string, message: string): Promise<unknown>
}

/** A connection that receives messages. It MUST be a connection only for subscriptions. */
export interface RedisSubscriber {
  subscribe(channel: string, listener: (message: string) => void): Promise<unknown>
}

const fromSend = (send: (args: string[]) => Promise<unknown>): RedisConnection => ({
  get: key => send(['GET', key]) as Promise<string | null>,
  mget: keys => send(['MGET', ...keys]) as Promise<(string | null)[]>,
  set: (key, value, options = {}) =>
    send([
      'SET',
      key,
      value,
      ...(options.ttlSeconds ? ['EX', String(options.ttlSeconds)] : []),
      ...(options.onlyIfMissing ? ['NX'] : []),
    ]),
  del: key => send(['DEL', key]),
  publish: (channel, message) => send(['PUBLISH', channel, message]),
})

/** The parts of an ioredis client that Benchdog uses. */
export interface IoredisLike {
  call(command: string, ...args: string[]): Promise<unknown>
}

/** The parts of an ioredis client in subscriber mode. */
export interface IoredisSubscriberLike {
  subscribe(channel: string): Promise<unknown>
  on(event: 'message', listener: (channel: string, message: string) => void): unknown
}

/** Commands on an ioredis (or Valkey) client. */
export function fromIoredis(client: IoredisLike): RedisConnection {
  return fromSend(([command, ...args]) => client.call(command!, ...args))
}

/** Subscriptions on a separate ioredis connection (`client.duplicate()`). */
export function ioredisSubscriber(client: IoredisSubscriberLike): RedisSubscriber {
  const listeners = new Map<string, Set<(message: string) => void>>()
  client.on('message', (channel, message) => {
    for (const listener of listeners.get(channel) ?? []) listener(message)
  })
  return {
    subscribe(channel, listener) {
      const set = listeners.get(channel) ?? new Set()
      set.add(listener)
      listeners.set(channel, set)
      return client.subscribe(channel)
    },
  }
}

/** The parts of a node-redis client that Benchdog uses. */
export interface NodeRedisLike {
  sendCommand(args: string[]): Promise<unknown>
}

/** The parts of a node-redis client in subscriber mode. */
export interface NodeRedisSubscriberLike {
  subscribe(channel: string, listener: (message: string) => void): Promise<unknown>
}

/** Commands on a node-redis client. */
export function fromNodeRedis(client: NodeRedisLike): RedisConnection {
  return fromSend(args => client.sendCommand(args))
}

/** Subscriptions on a separate node-redis connection (`client.duplicate()`). */
export function nodeRedisSubscriber(client: NodeRedisSubscriberLike): RedisSubscriber {
  return { subscribe: (channel, listener) => client.subscribe(channel, listener) }
}

/** Options for {@link RedisChangeFeed}. */
export interface RedisChangeFeedOptions {
  channel?: string
}

/** A change feed on Redis pub/sub. The message is the name of the changed environment. */
export class RedisChangeFeed implements ChangeFeed {
  readonly #publisher: RedisConnection
  readonly #subscriber: RedisSubscriber
  readonly #channel: string
  readonly #listeners = new Map<string, Set<() => void>>()
  #subscribed: Promise<unknown> | undefined

  constructor(
    publisher: RedisConnection,
    subscriber: RedisSubscriber,
    options: RedisChangeFeedOptions = {},
  ) {
    this.#publisher = publisher
    this.#subscriber = subscriber
    this.#channel = options.channel ?? 'benchdog:changes'
  }

  /** Resolves when Redis has confirmed the subscription. */
  ready(): Promise<unknown> {
    return this.#subscribed ?? Promise.resolve()
  }

  subscribe(environment: string, listener: () => void): () => void {
    this.#subscribed ??= this.#subscriber.subscribe(this.#channel, message => {
      for (const l of this.#listeners.get(message) ?? []) l()
    })
    const set = this.#listeners.get(environment) ?? new Set()
    set.add(listener)
    this.#listeners.set(environment, set)
    return () => set.delete(listener)
  }

  async publish(environment: string): Promise<void> {
    await this.#publisher.publish(this.#channel, environment)
  }
}

/** Options for {@link cachedStore}. */
export interface CachedStoreOptions {
  /** The key prefix. Default `benchdog`. */
  prefix?: string
  /** How long a cached flag set lives. Default 300 seconds. */
  ttlSeconds?: number
  /** A feed that each write publishes to, so other processes load again. */
  feed?: ChangeFeed
}

interface Cached {
  token: string
  set: FlagSet
}

const newToken = (): string => globalThis.crypto.randomUUID()

/**
 * A store with a shared Redis cache in front of it. Each write sets a new random token and
 * deletes the cached set. A reader reads the token before it reads the store, and keeps the
 * token with the cached set. A cached set is used only while its token is the current token, so
 * a slow reader that caches an old set after a write cannot make other processes use it. Any
 * token set after a commit is valid, so two writes that finish out of order are safe.
 */
export function cachedStore(
  store: FlagStore,
  redis: RedisConnection,
  options: CachedStoreOptions = {},
): FlagStore {
  const prefix = options.prefix ?? 'benchdog'
  const ttlSeconds = options.ttlSeconds ?? 300
  const setKey = (env: string) => `${prefix}:set:${env}`
  const tokenKey = (env: string) => `${prefix}:token:${env}`

  return {
    capabilities: store.capabilities,

    async load(environment) {
      const [raw, current] = await redis.mget([setKey(environment), tokenKey(environment)])
      if (raw != null && current != null) {
        const cached = JSON.parse(raw) as Cached
        if (cached.token === current) return cached.set
      }
      let token = current
      if (token == null) {
        await redis.set(tokenKey(environment), newToken(), { onlyIfMissing: true })
        token = await redis.get(tokenKey(environment))
      }
      const set = await store.load(environment)
      if (token != null) {
        await redis.set(setKey(environment), JSON.stringify({ token, set } satisfies Cached), {
          ttlSeconds,
        })
      }
      return set
    },

    version: environment => store.version(environment),

    async write(environment: string, change: Change, audit: AuditInput): Promise<AuditEntry> {
      const entry = await store.write(environment, change, audit)
      await redis.set(tokenKey(environment), newToken())
      await redis.del(setKey(environment))
      await options.feed?.publish(environment)
      return entry
    },

    auditLog: environment => store.auditLog(environment),
  }
}
