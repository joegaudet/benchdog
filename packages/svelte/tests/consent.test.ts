import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { createConsent } from '@benchdog-ts/client'
import { get } from 'svelte/store'
import { it } from 'vitest'

import { consentState } from '../src/index.js'

/** The `consentState` store, as a harness. */
class ConsentStoreHarness extends ComponentHarness {
  static create(): ConsentStoreHarness {
    return new ConsentStoreHarness({ driver: 'none' })
  }

  consent = createConsent({
    storage: null,
    session: null,
    gtag: null,
    gpc: false,
    fetch: async () => new Response(null),
  })
  store = consentState(this.consent)
  stop = this.store.subscribe(() => {})

  async value() {
    return get(this.store)
  }

  async choose(analytics: boolean): Promise<void> {
    await this.consent.choose({ analytics })
  }
}
Harness({ host: testId('svelte-consent') as Selector })(
  ConsentStoreHarness as abstract new (
    env: EnvConfig,
    parentScope?: readonly Selector[],
  ) => unknown,
  undefined as never,
)

it('consentState updates after a choice', async () => {
  const consent = ConsentStoreHarness.create()
  await consent.value().should.eql({ state: { choice: null, gpc: false }, hasChoice: false })
  await consent.choose(false)
  await consent
    .value()
    .should.eql({ state: { choice: { analytics: false }, gpc: false }, hasChoice: true })
})
