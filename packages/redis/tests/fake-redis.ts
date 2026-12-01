import type { RedisConnection } from '../src/index.js'

/** A Redis stand-in in memory, with the same commands that the package uses. */
export class FakeRedis implements RedisConnection {
  readonly data = new Map<string, string>()
  readonly #channels = new Map<string, Set<(message: string) => void>>()
  calls: string[] = []

  async get(key: string) {
    this.calls.push(`get ${key}`)
    return this.data.get(key) ?? null
  }
  async mget(keys: string[]) {
    this.calls.push(`mget ${keys.join(' ')}`)
    return keys.map(k => this.data.get(k) ?? null)
  }
  async set(
    key: string,
    value: string,
    options: { ttlSeconds?: number; onlyIfMissing?: boolean } = {},
  ) {
    this.calls.push(`set ${key}`)
    if (options.onlyIfMissing && this.data.has(key)) return
    this.data.set(key, value)
  }
  async del(key: string) {
    this.calls.push(`del ${key}`)
    this.data.delete(key)
  }
  async publish(channel: string, message: string) {
    for (const listener of this.#channels.get(channel) ?? []) listener(message)
  }
  async subscribe(channel: string, listener: (message: string) => void) {
    const set = this.#channels.get(channel) ?? new Set()
    set.add(listener)
    this.#channels.set(channel, set)
  }
}
