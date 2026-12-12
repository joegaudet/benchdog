import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import { service } from '@ember/service'
import { Button, Checkbox } from '@ember-joinery/ember'

import type BenchdogService from '../services/benchdog.ts'

/**
 * A dev toolbar: it lists the flags in the payload, and switches boolean flags with local
 * overrides. Render it only in development:
 *
 * ```gts
 * {{#if isDevelopment}}<BenchdogToolbar />{{/if}}
 * ```
 */
export default class BenchdogToolbar extends Component {
  @service declare benchdog: BenchdogService

  get rows() {
    const overrides = this.benchdog.overrides()
    return this.benchdog.keys.map(key => {
      const value = this.benchdog.value(key, null as never) as unknown
      return {
        key,
        value: JSON.stringify(value),
        isBoolean: typeof value === 'boolean',
        on: value === true,
        overridden: key in overrides,
      }
    })
  }

  get hasOverrides(): boolean {
    return Object.keys(this.benchdog.overrides()).length > 0
  }

  toggle = (key: string, checked: boolean | 'indeterminate') => {
    this.benchdog.override(key as never, (checked === true) as never)
  }

  reset = () => this.benchdog.clearOverrides()

  <template>
    <section class="benchdog-toolbar" aria-label="Benchdog flags">
      <h2>Flags</h2>
      <ul>
        {{#each this.rows as |row|}}
          <li data-flag={{row.key}} aria-label={{row.key}}>
            {{#if row.isBoolean}}
              <label>
                <Checkbox @checked={{row.on}} @onCheckedChange={{fn this.toggle row.key}} />
                {{row.key}}
              </label>
            {{else}}
              <span>{{row.key}}</span>
              <code>{{row.value}}</code>
            {{/if}}
            {{#if row.overridden}}<em>(override)</em>{{/if}}
          </li>
        {{/each}}
      </ul>
      {{#if this.hasOverrides}}
        <Button @variant="outline" @size="sm" {{on "click" this.reset}}>Clear overrides</Button>
      {{/if}}
    </section>
  </template>
}
