import { getOwner } from '@ember/owner'
import type Owner from '@ember/owner'
import { registerDestructor } from '@ember/destroyable'
import Service from '@ember/service'
import { tracked } from '@glimmer/tracking'
import { createClient, readPayload } from '@benchdog-ts/client'
import type { BooleanKey, BrowserClient, ClientOptions, Json, ValueOf } from '@benchdog-ts/client'

import type { AppFlags } from '../registry.ts'

/** The `benchdog` key in `config/environment.js`. */
export type BenchdogConfig = Omit<ClientOptions<AppFlags>, 'fetch' | 'EventSource'>

/**
 * The flag values in an Ember app. Templates and getters that read a flag render again when
 * the value changes: after a server change, or after an override.
 */
export default class BenchdogService extends Service {
  /** Changes after each update of values, so readers re-render. */
  @tracked private revision = 0

  #client: BrowserClient<AppFlags> | undefined
  #unsubscribe: (() => void) | undefined
  readonly #evaluations = new Set<(key: string, variation: string | null) => void>()

  /**
   * Calls `listener` when the app reads a flag of the payload, with its variation. RUM and the
   * exposure logger listen here. Returns a function that removes the listener.
   */
  onEvaluation(listener: (key: string, variation: string | null) => void): () => void {
    this.#evaluations.add(listener)
    return () => this.#evaluations.delete(listener)
  }

  constructor(owner: Owner) {
    super(owner)
    registerDestructor(this, () => {
      this.#unsubscribe?.()
      this.#client?.close()
    })
  }

  /** The client. It is made at first use, from the app config and the page's payload. */
  get client(): BrowserClient<AppFlags> {
    if (!this.#client) {
      const env = getOwner(this)?.lookup('config:environment') as
        { benchdog?: BenchdogConfig } | undefined
      this.configure({ live: true, ...env?.benchdog })
    }
    return this.#client!
  }

  /** Replaces the client. Tests and apps with their own settings call this. */
  configure(
    options: BenchdogConfig & Partial<Pick<ClientOptions<AppFlags>, 'fetch' | 'EventSource'>>,
  ): void {
    this.#unsubscribe?.()
    this.#client?.close()
    const payload = options.payload ?? readPayload()
    this.#client = createClient<AppFlags>({
      ...options,
      ...(payload ? { payload } : {}),
      onEvaluation: (key, variation) => {
        options.onEvaluation?.(key, variation)
        for (const listener of this.#evaluations) listener(key, variation)
      },
    })
    this.#unsubscribe = this.#client.subscribe(() => this.revision++)
    this.revision++
  }

  ready(): Promise<void> {
    return this.client.ready()
  }

  enabled(key: BooleanKey<AppFlags>): boolean {
    void this.revision
    return this.client.enabled(key)
  }

  value<K extends keyof AppFlags & string>(
    key: K,
    defaultValue: ValueOf<AppFlags[K]>,
  ): ValueOf<AppFlags[K]> {
    void this.revision
    return this.client.value(key, defaultValue)
  }

  /** The flag keys in the payload and the overrides, for the dev toolbar. */
  get keys(): string[] {
    void this.revision
    return [
      ...new Set([
        ...Object.keys(this.client.payload?.flags ?? {}),
        ...Object.keys(this.client.overrides()),
      ]),
    ].sort()
  }

  override<K extends keyof AppFlags & string>(key: K, value: ValueOf<AppFlags[K]>): void {
    this.client.override(key, value)
  }

  overrides(): Record<string, Json> {
    void this.revision
    return this.client.overrides()
  }

  clearOverrides(): void {
    this.client.clearOverrides()
  }
}

declare module '@ember/service' {
  interface Registry {
    benchdog: BenchdogService
  }
}
