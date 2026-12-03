import Component from '@glimmer/component'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { Button } from '@ember-joinery/ember'

import BenchdogConsentPreferences from './consent-preferences.gts'
import type ConsentService from '../services/benchdog-consent.ts'

/**
 * The consent banner. It shows until the user makes a choice for the current version of the
 * consent settings: accept all, refuse all, or choose in the preferences dialog.
 */
export default class BenchdogConsentBanner extends Component {
  @service('benchdogConsent') declare consent: ConsentService

  acceptAll = () => this.consent.acceptAll()
  refuseAll = () => this.consent.refuseAll()

  <template>
    {{#unless this.consent.hasChoice}}
      <section class="bd-consent-banner" role="region" aria-label="Privacy choices">
        <p>
          This site collects data to improve the product, with your consent. Necessary data is always on.
          {{#if this.consent.policyUrl}}
            <a href={{this.consent.policyUrl}}>Privacy policy</a>
          {{/if}}
        </p>
        <div class="bd-consent-actions">
          <Button @variant="outline" {{on "click" this.refuseAll}}>Refuse all</Button>
          <BenchdogConsentPreferences @label="Choose" />
          <Button {{on "click" this.acceptAll}}>Accept all</Button>
        </div>
      </section>
    {{/unless}}
  </template>
}
