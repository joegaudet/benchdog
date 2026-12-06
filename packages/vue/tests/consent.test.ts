import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { createConsent } from '@benchdog-ts/client'
import { effectScope } from 'vue'
import { it } from 'vitest'

import { useConsent } from '../src/index.js'

/** `useConsent` in an effect scope, as a harness. */
class ConsentRefHarness extends ComponentHarness {
  static create(): ConsentRefHarness {
    const harness = new ConsentRefHarness({ driver: 'none' })
    harness.ref = harness.scope.run(() => useConsent(harness.consent))!
    return harness
  }

  consent = createConsent({
    storage: null,
    session: null,
    gtag: null,
    gpc: false,
    fetch: async () => new Response(null),
  })
  scope = effectScope()
  ref!: ReturnType<typeof useConsent>

  async value() {
    return this.ref.value
  }

  async choose(analytics: boolean): Promise<void> {
    await this.consent.choose({ analytics })
  }
}
Harness({ host: testId('vue-consent') as Selector })(
  ConsentRefHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

it('useConsent updates the ref after a choice', async () => {
  const consent = ConsentRefHarness.create()
  await consent.value().should.eql({ state: { choice: null, gpc: false }, hasChoice: false })
  await consent.choose(true)
  await consent
    .value()
    .should.eql({ state: { choice: { analytics: true }, gpc: false }, hasChoice: true })
})
