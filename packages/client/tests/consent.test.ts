import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import type { ConsentDecision, ConsentModeKeys, ConsentState } from '@benchdog-ts/core'
import { describe, it } from 'vitest'

import { createConsent } from '../src/index.js'
import type { Consent, ConsentOptions } from '../src/index.js'

/** A `Storage` in memory. */
class MemoryStorage {
  map = new Map<string, string>()
  getItem = (key: string) => this.map.get(key) ?? null
  setItem = (key: string, value: string) => void this.map.set(key, value)
  removeItem = (key: string) => void this.map.delete(key)
}

/** The consent service with storages, requests and gtag calls in memory, as a harness. */
class ConsentHarness extends ComponentHarness {
  static create(
    options: Partial<ConsentOptions> = {},
    storage = new MemoryStorage(),
  ): ConsentHarness {
    const harness = new ConsentHarness({ driver: 'none' })
    harness.storage = storage
    let n = 0
    harness.consent = createConsent({
      storage,
      session: harness.session,
      gpc: false,
      random: () => `id-${++n}`,
      fetch: async (url, init) => {
        harness.requests.push(`${init.method} ${url} ${String(init.body)}`)
        return new Response(null, { status: 204 })
      },
      gtag: (...args: unknown[]) => void harness.gtag.push(args),
      ...options,
    })
    return harness
  }

  consent!: Consent
  storage!: MemoryStorage
  session = new MemoryStorage()
  requests: string[] = []
  gtag: unknown[][] = []

  async state(): Promise<ConsentState> {
    return this.consent.state()
  }
  async hasChoice(): Promise<boolean> {
    return this.consent.hasChoice()
  }
  async decision(kind: string): Promise<ConsentDecision> {
    return this.consent.decision(kind)
  }
  async choose(choice: {
    analytics?: boolean
    replay?: boolean
    marketing?: boolean
  }): Promise<void> {
    await this.consent.choose(choice)
  }
  async identity() {
    return this.consent.identity()
  }
  async identify(): Promise<void> {
    await this.consent.identify()
  }
  /** The keys that the service keeps in the browser. */
  async storedKeys(): Promise<string[]> {
    return [...this.storage.map.keys(), ...this.session.map.keys()].sort()
  }
  async sentRequests(): Promise<string[]> {
    return [...this.requests]
  }
  async gtagCalls(): Promise<unknown[][]> {
    return this.gtag.map(call => [...call])
  }
}
Harness({ host: testId('benchdog-consent') as Selector })(
  ConsentHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

const denied: ConsentModeKeys = {
  ad_personalization: 'denied',
  ad_storage: 'denied',
  ad_user_data: 'denied',
  analytics_storage: 'denied',
}

describe('createConsent, opt-in', () => {
  it('starts with no choice, in the cookieless mode, and stores no id', async () => {
    const c = ConsentHarness.create()
    await c.state().should.eql({ choice: null, gpc: false })
    await c.hasChoice().should.be.false()
    await c.decision('event').should.equal('drop')
    await c.decision('page_view').should.equal('anonymous')
    await c.identity().should.eql({ actor: null, anonymousId: null, session: null })
    await c.storedKeys().should.eql([])
    await c.gtagCalls().should.eql([['consent', 'default', denied]])
  })

  it('keeps the choice, logs it, updates Consent Mode, and makes the ids after a grant', async () => {
    const c = ConsentHarness.create()
    await c.choose({ analytics: true, replay: false, marketing: false })
    await c.hasChoice().should.be.true()
    await c.decision('event').should.equal('full')
    await c.identity().should.eql({ actor: null, anonymousId: 'id-1', session: 'id-2' })
    await c
      .storedKeys()
      .should.eql(['benchdog:anonymous_id', 'benchdog:consent', 'benchdog:session_id'])
    await c
      .sentRequests()
      .should.eql([
        'POST /benchdog/api/observe/consent {"anonymousId":"id-1","choice":{"analytics":true,"replay":false,"marketing":false},"gpc":false,"version":"1"}',
      ])
    await c.gtagCalls().should.eql([
      ['consent', 'default', denied],
      ['consent', 'update', { ...denied, analytics_storage: 'granted' }],
    ])
  })

  it('removes the ids when the user refuses analytics', async () => {
    const c = ConsentHarness.create()
    await c.choose({ analytics: true })
    await c.identity()
    await c.choose({ analytics: false })
    await c.identity().should.eql({ actor: null, anonymousId: null, session: null })
    await c.storedKeys().should.eql(['benchdog:consent'])
  })

  it('reads the stored choice, and asks again when the version changes', async () => {
    const storage = new MemoryStorage()
    await ConsentHarness.create({ version: 'v1' }, storage).choose({ analytics: true })
    await ConsentHarness.create({ version: 'v1' }, storage).hasChoice().should.be.true()
    await ConsentHarness.create({ version: 'v2' }, storage)
      .state()
      .should.eql({ choice: null, gpc: false })
  })

  it('links the anonymous id to the signed-in actor', async () => {
    const c = ConsentHarness.create({ environment: 'production' })
    await c.choose({ analytics: true })
    await c.identify()
    await c
      .sentRequests()
      .should.eql([
        'POST /benchdog/api/observe/consent {"environment":"production","anonymousId":"id-1","choice":{"analytics":true},"gpc":false,"version":"1"}',
        'POST /benchdog/api/observe/identify {"environment":"production","anonymousId":"id-1"}',
      ])
  })
})

describe('createConsent, opt-out', () => {
  it('sends analytics before a choice, and GPC refuses marketing', async () => {
    const c = ConsentHarness.create({ mode: 'opt-out', gpc: true })
    await c.hasChoice().should.be.false()
    await c.decision('event').should.equal('full')
    await c.decision('replay').should.equal('drop')
    await c.decision('marketing').should.equal('drop')
  })
})
