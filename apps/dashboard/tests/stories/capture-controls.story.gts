import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import type { PlayContext } from '@jig-ts/harnessed'

import { ConsoleLevelsControl, TextRowsControl } from 'benchdog-dashboard/components/capture-controls'
import { CaptureRulesHarness } from '../harnesses/observe.ts'

/** The capture controls with a state, as the Privacy form gives them. */
class CaptureControls extends Component {
  @tracked levels = ['log', 'info', 'warn', 'error']
  @tracked urls: string[] = []
  @tracked headers: string[] = []
  setLevels = (v: string[]) => (this.levels = v)
  setUrls = (v: string[]) => (this.urls = v)
  setHeaders = (v: string[]) => (this.headers = v)

  <template>
    <div role="group" aria-label="Capture rules">
      <ConsoleLevelsControl @id="levels" @name="levels" @type="checkbox" @label="Console levels" @value={{this.levels}} @onChange={{this.setLevels}} />
      <TextRowsControl @id="urls" @name="urls" @type="text" @label="Network allow list" @noun="URL" @value={{this.urls}} @onChange={{this.setUrls}} />
      <TextRowsControl @id="headers" @name="headers" @type="text" @label="Headers to record" @noun="header" @value={{this.headers}} @onChange={{this.setHeaders}} />
    </div>
  </template>
}

// FR-15: the console levels as check boxes, and rows for the allow list and the headers.
export const story = {
  name: 'Observe/Capture rules',
  parameters: { order: 14 },
  harness: CaptureRulesHarness,
  play: async ({ env }: PlayContext<CaptureRulesHarness>) => {
    const capture = new CaptureRulesHarness(env)
    await capture.levels().should.eql(['log', 'info', 'warn', 'error'])
    await capture.setLevel('debug', true)
    await capture.levels().should.eql(['debug', 'log', 'info', 'warn', 'error'])
    await capture.addUrl('https://shop.example/orders')
    await capture.addHeader('content-type')
  },
}

export const template = <template><CaptureControls /></template>
