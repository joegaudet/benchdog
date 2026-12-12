import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, rerender, settled } from '@ember/test-helpers'
import { Flag, enabled, flagValue } from '@benchdog-ts/ember'
import { setFlag, setupBenchdog } from '@benchdog-ts/ember/test-support'
import type BenchdogService from '@benchdog-ts/ember/services/benchdog'
import { ember } from '@harnessed-ts/ember'

import { ShownBlocks } from '../harnesses/blocks.ts'

module('Integration | flags', function (hooks) {
  setupRenderingTest(hooks)

  module('with values', function (hooks) {
    setupBenchdog(hooks, { 'new-checkout': true, theme: 'ocean' })

    test('the enabled helper reads a boolean flag', async function () {
      await render(
        <template>
          <div data-testid="blocks">{{#if (enabled "new-checkout")}}<p data-testid="on">on</p>{{/if}}</div>
        </template>,
      )
      await new ShownBlocks(ember()).names().should.eql(['on'])
    })

    test('the flagValue helper reads a value, or the default', async function () {
      await render(
        <template>
          <div data-testid="blocks"><p data-testid="theme">{{flagValue "theme" "classic"}}</p></div>
        </template>,
      )
      await new ShownBlocks(ember()).text('theme').should.equal('ocean')
    })

    test('<Flag> shows its block when the flag is on', async function () {
      await render(
        <template>
          <div data-testid="blocks"><Flag @key="new-checkout"><:default><p data-testid="new">new</p></:default><:off><p data-testid="old">old</p></:off></Flag></div>
        </template>,
      )
      await new ShownBlocks(ember()).names().should.eql(['new'])
    })

    test('templates render again after setFlag', async function () {
      await render(
        <template>
          <div data-testid="blocks"><Flag @key="new-checkout"><:default><p data-testid="new">new</p></:default><:off><p data-testid="old">old</p></:off></Flag></div>
        </template>,
      )
      setFlag('new-checkout', false)
      await rerender()
      await new ShownBlocks(ember()).names().should.eql(['old'])
    })
  })

  module('with no values', function (hooks) {
    setupBenchdog(hooks)

    test('a missing flag is off, and a missing value is the default', async function () {
      await render(
        <template>
          <div data-testid="blocks">
            <Flag @key="new-checkout"><p data-testid="new">new</p></Flag>
            <p data-testid="theme">{{flagValue "theme" "classic"}}</p>
          </div>
        </template>,
      )
      const blocks = new ShownBlocks(ember())
      await blocks.names().should.eql(['theme'])
      await blocks.text('theme').should.equal('classic')
    })
  })

  module('live updates', function () {
    test('renders again when the server sends a change', async function () {
      let on = false
      const sources: { emit(): void }[] = []
      class FakeEventSource {
        listener = () => {}
        constructor() {
          sources.push({ emit: () => this.listener() })
        }
        addEventListener(_type: string, listener: () => void) {
          this.listener = listener
        }
        close() {}
      }
      const benchdog = this.owner.lookup('service:benchdog') as BenchdogService
      benchdog.configure({
        live: true,
        EventSource: FakeEventSource,
        fetch: async () =>
          Response.json({ generatedAt: '2026-12-01T00:00:00Z', flags: { 'new-checkout': { value: on, variation: null } } }),
      })
      await benchdog.ready()
      await render(
        <template><div data-testid="blocks"><Flag @key="new-checkout"><p data-testid="new">new</p></Flag></div></template>,
      )
      const blocks = new ShownBlocks(ember())
      await blocks.names().should.eql([])

      on = true
      sources[0]!.emit()
      await benchdog.client.settled()
      await settled()
      await blocks.names().should.eql(['new'])
    })
  })
})
