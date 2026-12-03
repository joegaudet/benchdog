import { ComponentHarness, Harness, role } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'

/** Sets the host of a harness (see toolbar.harness.ts for why it is a call). */
function host(selector: Selector) {
  return (Class: abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown) =>
    Harness({ host: selector })(Class, undefined as never)
}

/** A category of the preferences dialog. */
export type ConsentCategory = 'Analytics' | 'Session replay' | 'Marketing'

/** The preferences of `<BenchdogConsentPreferences>`: a dialog named "Privacy preferences". */
export class ConsentPreferencesHarness extends ComponentHarness {
  /** `true` when the switch of the category is on. */
  async isOn(category: ConsentCategory): Promise<boolean> {
    return (
      (await this.elementBy(role('switch', { name: category })).attribute('aria-checked')) ===
      'true'
    )
  }

  /** Sets the switch of the category. */
  async set(category: ConsentCategory, on: boolean): Promise<void> {
    if ((await this.isOn(category)) !== on)
      await this.elementBy(role('switch', { name: category })).click()
  }

  async save(): Promise<void> {
    await this.elementBy(role('button', { name: 'Save choices' })).click()
  }

  async cancel(): Promise<void> {
    await this.elementBy(role('button', { name: 'Cancel' })).click()
  }
}
host(role('dialog', { name: 'Privacy preferences' }))(ConsentPreferencesHarness)

/** `<BenchdogConsentBanner>`: a region named "Privacy choices". It is absent after a choice. */
export class ConsentBannerHarness extends ComponentHarness {
  async acceptAll(): Promise<void> {
    await this.elementBy(role('button', { name: 'Accept all' })).click()
  }

  async refuseAll(): Promise<void> {
    await this.elementBy(role('button', { name: 'Refuse all' })).click()
  }

  /** Opens the preferences dialog with "Choose". */
  async choose(): Promise<void> {
    await this.elementBy(role('button', { name: 'Choose' })).click()
  }

  /** The link to the privacy policy, or `null`. */
  async policyUrl(): Promise<string | null> {
    const link = this.elementBy(role('link', { name: 'Privacy policy' }))
    return (await link.count()) ? link.attribute('href') : null
  }
}
host(role('region', { name: 'Privacy choices' }))(ConsentBannerHarness)
