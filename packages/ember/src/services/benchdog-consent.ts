import { getOwner } from '@ember/owner'
import type Owner from '@ember/owner'
import { registerDestructor } from '@ember/destroyable'
import Service, { service } from '@ember/service'
import { tracked } from '@glimmer/tracking'
import { createConsent } from '@benchdog-ts/client'
import type { Consent, ConsentOptions } from '@benchdog-ts/client'
import type { ConsentDecision, ConsentState, EventIdentity } from '@benchdog-ts/core'

import type BenchdogService from './benchdog.ts'

/** The `benchdogConsent` key in `config/environment.js`. */
export type ConsentConfig = Omit<ConsentOptions, 'fetch' | 'storage' | 'session' | 'gtag'>

type Choice = NonNullable<ConsentState['choice']>

/**
 * The consent choice of the user, as a tracked service (OBSERVE.md section 3). The mode, the
 * version and the policy URL come from `rules.consent` of the flag payload, else from the app
 * config. `<BenchdogConsentBanner>` and `<BenchdogConsentPreferences>` call it.
 */
export default class ConsentService extends Service {
  @service declare benchdog: BenchdogService

  /** Changes after each choice, so readers re-render. */
  @tracked private revision = 0

  #consent: Consent | undefined
  #unsubscribe: (() => void) | undefined

  constructor(owner: Owner) {
    super(owner)
    registerDestructor(this, () => this.#unsubscribe?.())
  }

  /** The consent settings of the flag payload: `rules.consent`. */
  get settings(): { mode: 'opt-in' | 'opt-out'; version: string; policyUrl?: string } | undefined {
    return this.benchdog.client.payload?.rules?.consent
  }

  get consent(): Consent {
    if (!this.#consent) {
      const env = getOwner(this)?.lookup('config:environment') as
        { benchdogConsent?: ConsentConfig } | undefined
      const settings = this.settings
      this.configure({
        ...(settings ? { mode: settings.mode, version: settings.version } : {}),
        ...env?.benchdogConsent,
      })
    }
    return this.#consent!
  }

  /** Replaces the service. Tests and apps with their own settings call this. */
  configure(options: ConsentOptions): void {
    this.#unsubscribe?.()
    this.#consent = createConsent(options)
    this.#unsubscribe = this.#consent.subscribe(() => this.revision++)
    this.revision++
  }

  get state(): ConsentState {
    void this.revision
    return this.consent.state()
  }

  get hasChoice(): boolean {
    void this.revision
    return this.consent.hasChoice()
  }

  get policyUrl(): string | undefined {
    return this.settings?.policyUrl
  }

  decision(kind: string): ConsentDecision {
    void this.revision
    return this.consent.decision(kind)
  }

  choose(choice: Choice): Promise<void> {
    return this.consent.choose(choice)
  }

  acceptAll(): Promise<void> {
    return this.choose({ analytics: true, replay: true, marketing: true })
  }

  refuseAll(): Promise<void> {
    return this.choose({ analytics: false, replay: false, marketing: false })
  }

  identity(): EventIdentity {
    void this.revision
    return this.consent.identity()
  }

  identify(): Promise<void> {
    return this.consent.identify()
  }
}

declare module '@ember/service' {
  interface Registry {
    benchdogConsent: ConsentService
  }
}
