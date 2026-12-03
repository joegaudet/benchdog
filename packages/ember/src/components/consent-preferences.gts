import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import { Button, Dialog, Switch } from '@ember-joinery/ember'

import type ConsentService from '../services/benchdog-consent.ts'

type Category = 'analytics' | 'replay' | 'marketing'

const CATEGORIES: { key: Category; label: string; about: string }[] = [
  { key: 'analytics', label: 'Analytics', about: 'Counts of pages and events, experiments, traces and logs.' },
  { key: 'replay', label: 'Session replay', about: 'A recording of the page, with all text and inputs hidden. It needs analytics.' },
  { key: 'marketing', label: 'Marketing', about: 'Data for advertisements. Global Privacy Control refuses it.' },
]

interface Signature {
  Args: {
    /** The text of the button that opens the dialog. Default "Privacy settings". */
    label?: string
  }
}

/**
 * A button that opens the privacy preferences: one switch for each category. "Save choices"
 * keeps the choice. The app can show it in its footer, so that the user can change the choice.
 */
export default class BenchdogConsentPreferences extends Component<Signature> {
  @service('benchdogConsent') declare consent: ConsentService
  @tracked draft: Record<Category, boolean> = { analytics: false, replay: false, marketing: false }

  /** The dialog starts from the current choice. */
  load = () => {
    const choice = this.consent.state.choice
    this.draft = {
      analytics: choice?.analytics === true,
      replay: choice?.replay === true,
      marketing: choice?.marketing === true,
    }
  }

  set = (key: Category, on: boolean) => {
    this.draft = { ...this.draft, [key]: on }
  }

  isOn = (key: Category) => this.draft[key]

  save = async () => {
    await this.consent.choose({ ...this.draft })
  }

  <template>
    <Dialog @name="benchdog-privacy" as |d|>
      <Button @variant="outline" {{d.trigger}} {{on "click" this.load}}>{{if @label @label "Privacy settings"}}</Button>
      <d.Content>
        <d.Header>
          <d.Title>Privacy preferences</d.Title>
          <d.Description>Choose the data that this site can collect. Necessary data is always on.</d.Description>
        </d.Header>
        <ul class="bd-consent-categories">
          {{#each CATEGORIES as |c|}}
            <li>
              <Switch @checked={{this.isOn c.key}} @onCheckedChange={{fn this.set c.key}} aria-label={{c.label}} />
              <span><strong>{{c.label}}</strong> <span>{{c.about}}</span></span>
            </li>
          {{/each}}
        </ul>
        <d.Footer>
          <Button @variant="outline" {{d.close}}>Cancel</Button>
          <Button {{on "click" this.save}} {{d.close}}>Save choices</Button>
        </d.Footer>
      </d.Content>
    </Dialog>
  </template>
}
