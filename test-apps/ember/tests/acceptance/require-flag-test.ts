import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { currentURL, visit } from '@ember/test-helpers'
import { setupBenchdog } from '@benchdog-ts/ember/test-support'

module('Acceptance | requireFlag', function (hooks) {
  setupApplicationTest(hooks)

  module('flag on', function (hooks) {
    setupBenchdog(hooks, { 'new-checkout': true })

    test('opens the route', async function (assert) {
      await visit('/checkout')
      assert.strictEqual(currentURL(), '/checkout')
      assert.dom('h1').hasText('New checkout')
    })
  })

  module('flag off', function (hooks) {
    setupBenchdog(hooks, { 'new-checkout': false })

    test('sends the user to the other route', async function (assert) {
      await visit('/checkout')
      assert.strictEqual(currentURL(), '/')
      assert.dom('h1').hasText('Home')
    })
  })
})
