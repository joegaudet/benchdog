import { BenchdogConsentBanner } from '@benchdog-ts/ember/consent'
import { ConsentBannerHarness, ConsentPreferencesHarness, MemoryConsentStorage } from '@benchdog-ts/ember/test-support'
import type { ConsentService } from '@benchdog-ts/ember/consent'
import type { PlayContext } from '@jig-ts/harnessed'
import type { StorySetup } from '@jig-ts/ember'
import { withFlags } from 'test-app/tests/stories/support/benchdog'

/** A consent service with a new storage in memory and no network, so the banner shows. */
const freshConsent: StorySetup = context => {
  const { owner } = context
  // The consent service reads rules.consent of the flag payload.
  const flags = withFlags({})(context)
  const consent = (owner as { lookup(name: string): unknown }).lookup('service:benchdog-consent') as ConsentService
  consent.configure({
    mode: 'opt-in',
    version: 'story',
    gpc: false,
    storage: new MemoryConsentStorage(),
    session: new MemoryConsentStorage(),
    gtag: null,
    fetch: async () => new Response(null, { status: 204 }),
  })
  return flags
}

export const story = {
  name: 'Benchdog/Consent banner',
  parameters: { order: 3 },
  setup: freshConsent,
  harness: ConsentBannerHarness,
  play: async ({ harness, env }: PlayContext<ConsentBannerHarness>) => {
    await harness.choose()
    const preferences = new ConsentPreferencesHarness(env)
    await preferences.set('Analytics', true)
    await preferences.isOn('Analytics').should.be.true()
    await preferences.save()
    await new ConsentBannerHarness(env).should.be.absent()
  },
}

export const template = <template><BenchdogConsentBanner /></template>
