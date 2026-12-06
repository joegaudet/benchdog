import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { BenchdogConsentBanner, BenchdogConsentPreferences } from '@benchdog-ts/ember/consent'
import {
  ConsentBannerHarness,
  ConsentPreferencesHarness,
  setupBenchdog,
  setupConsent,
} from '@benchdog-ts/ember/test-support'
import { ComponentHarness, Harness, role, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'

import type { ConsentRecorder } from '@benchdog-ts/ember/test-support'

/** What the consent service sent and kept, as a harness. No method uses the DOM. */
class RecorderHarness extends ComponentHarness {
  static of(recorder: ConsentRecorder): RecorderHarness {
    const harness = new RecorderHarness({ driver: 'none' })
    harness.recorder = recorder
    return harness
  }

  recorder!: ConsentRecorder

  /** The choice of each consent request. */
  async consentChoices(): Promise<unknown[]> {
    return this.recorder.requests
      .filter(r => r.path === '/benchdog/api/observe/consent')
      .map(r => (r.body as { choice: unknown }).choice)
  }

  async storedKeys(): Promise<string[]> {
    return [...this.recorder.storage.items.keys()].sort()
  }
}
Harness({ host: testId('consent-recorder') as Selector })(
  RecorderHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

/** The button of `<BenchdogConsentPreferences>` that opens the dialog. */
class SettingsButtonHarness extends ComponentHarness {
  async open(): Promise<void> {
    await this.self.click()
  }
}
Harness({ host: role('button', { name: 'Privacy settings' }) })(
  SettingsButtonHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

module('Harnesses | ConsentBannerHarness', function (hooks) {
  setupRenderingTest(hooks)
  setupBenchdog(hooks)
  const recorder = setupConsent(hooks, { mode: 'opt-in', version: 'v1' })

  test('accepts all, logs the choice and goes away', async function () {
    await render(<template><BenchdogConsentBanner /></template>)
    const banner = new ConsentBannerHarness(ember())
    await banner.acceptAll()
    await banner.should.be.absent()
    await RecorderHarness.of(recorder())
      .consentChoices()
      .should.eql([{ analytics: true, replay: true, marketing: true }])
    await RecorderHarness.of(recorder())
      .storedKeys()
      .should.eql(['benchdog:anonymous_id', 'benchdog:consent'])
  })

  test('refuses all, and keeps no id', async function () {
    await render(<template><BenchdogConsentBanner /></template>)
    await new ConsentBannerHarness(ember()).refuseAll()
    await new ConsentBannerHarness(ember()).should.be.absent()
    await RecorderHarness.of(recorder()).storedKeys().should.eql(['benchdog:consent'])
  })

  test('chooses each category in the preferences dialog', async function () {
    await render(<template><BenchdogConsentBanner /></template>)
    await new ConsentBannerHarness(ember()).choose()
    const preferences = new ConsentPreferencesHarness(ember())
    await preferences.isOn('Analytics').should.be.false()
    await preferences.set('Analytics', true)
    await preferences.isOn('Analytics').should.be.true()
    await preferences.save()
    await new ConsentBannerHarness(ember()).should.be.absent()
    await RecorderHarness.of(recorder())
      .consentChoices()
      .should.eql([{ analytics: true, replay: false, marketing: false }])
  })

  test('the preferences start from the current choice', async function () {
    await render(
      <template>
        <BenchdogConsentBanner />
        <BenchdogConsentPreferences />
      </template>,
    )
    await new ConsentBannerHarness(ember()).acceptAll()
    await new SettingsButtonHarness(ember()).open()
    await new ConsentPreferencesHarness(ember()).isOn('Marketing').should.be.true()
  })
})

