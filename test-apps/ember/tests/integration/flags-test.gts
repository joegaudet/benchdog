import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { click, render, rerender, settled } from '@ember/test-helpers'
import { Flag, BenchdogToolbar, enabled, flagValue } from '@benchdog-ts/ember'
import { setFlag, setupBenchdog } from '@benchdog-ts/ember/test-support'
import type BenchdogService from '@benchdog-ts/ember/services/benchdog'

module('Integration | flags', function (hooks) {
  setupRenderingTest(hooks)

  module('with values', function (hooks) {
    setupBenchdog(hooks, { 'new-checkout': true, theme: 'ocean' })

    test('the enabled helper reads a boolean flag', async function (assert) {
      await render(<template>{{#if (enabled "new-checkout")}}<p id="on">on</p>{{/if}}</template>)
      assert.dom('#on').exists()
    })

    test('the flagValue helper reads a value, or the default', async function (assert) {
      await render(
        <template>
          <p id="theme">{{flagValue "theme" "classic"}}</p>
        </template>,
      )
      assert.dom('#theme').hasText('ocean')
    })

    test('<Flag> shows its block when the flag is on', async function (assert) {
      await render(
        <template>
          <Flag @key="new-checkout"><:default><p id="new">new</p></:default><:off><p id="old">old</p></:off></Flag>
        </template>,
      )
      assert.dom('#new').exists()
      assert.dom('#old').doesNotExist()
    })

    test('templates render again after setFlag', async function (assert) {
      await render(
        <template>
          <Flag @key="new-checkout"><:default><p id="new">new</p></:default><:off><p id="old">old</p></:off></Flag>
        </template>,
      )
      setFlag('new-checkout', false)
      await rerender()
      assert.dom('#old').exists()
      assert.dom('#new').doesNotExist()
    })
  })

  module('with no values', function (hooks) {
    setupBenchdog(hooks)

    test('a missing flag is off, and a missing value is the default', async function (assert) {
      await render(
        <template>
          <Flag @key="new-checkout"><p id="new">new</p></Flag>
          <p id="theme">{{flagValue "theme" "classic"}}</p>
        </template>,
      )
      assert.dom('#new').doesNotExist()
      assert.dom('#theme').hasText('classic')
    })
  })

  module('toolbar', function (hooks) {
    setupBenchdog(hooks, { 'new-checkout': false, theme: 'ocean' })

    test('switches a boolean flag with an override, and clears it', async function (assert) {
      await render(
        <template>
          <BenchdogToolbar />
          <Flag @key="new-checkout"><p id="new">new</p></Flag>
        </template>,
      )
      assert.dom('[data-flag="new-checkout"] input').isNotChecked()
      assert.dom('[data-flag="theme"] code').hasText('"ocean"')

      await click('[data-flag="new-checkout"] input')
      assert.dom('#new').exists()
      assert.dom('[data-flag="new-checkout"] em').hasText('(override)')

      await click('.benchdog-toolbar button')
      assert.dom('#new').doesNotExist()
      assert.dom('[data-flag="new-checkout"] em').doesNotExist()
    })
  })

  module('live updates', function () {
    test('renders again when the server sends a change', async function (assert) {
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
      await render(<template><Flag @key="new-checkout"><p id="new">new</p></Flag></template>)
      assert.dom('#new').doesNotExist()

      on = true
      sources[0]!.emit()
      await benchdog.client.settled()
      await settled()
      assert.dom('#new').exists()
    })
  })
})
