import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import type { PlayContext } from '@jig-ts/harnessed'

import ListInspector from 'benchdog-dashboard/components/list-inspector'
import { ListInspectorHarness } from '../harnesses/inspector.ts'

const FLAGS = [
  { key: 'new-checkout', owner: '@checkout', state: 'Rolling 50%' },
  { key: 'search-v2', owner: '@search', state: 'Rolling 10%' },
  { key: 'dark-mode', owner: '@web', state: 'On' },
]
const ids = FLAGS.map(f => f.key)
const eq = (a: unknown, b: unknown) => a === b

/** A list of flags with the selection in the component, as a controller keeps it in `sel`. */
class FlagsDemo extends Component {
  @tracked sel = 'new-checkout'

  select = (key: string) => {
    this.sel = key
  }

  close = () => {
    this.sel = ''
  }

  get flag() {
    return FLAGS.find(f => f.key === this.sel)
  }

  <template>
    <ListInspector @label="Flag" @selected={{this.sel}} @ids={{ids}} @onSelect={{this.select}} @onClose={{this.close}}>
      <:list>
        <ul class="bd-story-list" role="grid" aria-label="Flags" tabindex="0">
          {{#each FLAGS as |f|}}
            <li role="row" aria-selected={{if (eq f.key this.sel) "true" "false"}}>
              <button type="button" class="bd-link-button" {{on "click" (fn this.select f.key)}}>{{f.key}}</button>
            </li>
          {{/each}}
        </ul>
      </:list>
      <:pane as |pane|>
        <pane.Header>
          <pane.Title><span class="bd-mono">{{this.flag.key}}</span></pane.Title>
          <button type="button" class="bd-link-button" {{on "click" this.close}}>Close</button>
        </pane.Header>
        <pane.Body><p data-test-flag-state>{{this.flag.state}} · {{this.flag.owner}}</p></pane.Body>
      </:pane>
    </ListInspector>
  </template>
}

export const story = {
  name: 'Dashboard/List inspector',
  parameters: { order: 16 },
  harness: ListInspectorHarness,
  play: async ({ env }: PlayContext<ListInspectorHarness>) => {
    const view = new ListInspectorHarness(env)
    await view.label().should.equal('Flag')
    await view.title().should.equal('new-checkout')
    await view.textOf('flag-state').should.equal('Rolling 50% · @checkout')
    // Keys (J, K, Esc) and the close are in the integration test: in Jig the pane's exit does not
    // settle, and Jig has its own keys for its stories.
  },
}

// The inspector measures its own width: below 768 px its pane is a sheet. The story shows a desktop.
export const template = <template><div style="width: 1100px; height: 480px"><FlagsDemo /></div></template>
