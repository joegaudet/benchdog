import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { setFlag, setupBenchdog } from '@benchdog-ts/ember/test-support'
import { CheckoutPage, HomePage } from 'test-app/tests/pages'

module('Acceptance | requireFlag', function (hooks) {
  setupApplicationTest(hooks)

  module('flag on', function (hooks) {
    setupBenchdog(hooks, { 'new-checkout': true })

    test('opens the route', async function () {
      const checkout = new CheckoutPage(ember())
      await checkout.goto()
      await checkout.title().should.equal('New checkout')
    })

    test('setFlag turns the flag off for one test', async function () {
      setFlag('new-checkout', false)
      await visit('/checkout')
      const home = new HomePage(ember())
      await home.expectReady()
      await home.title().should.equal('Home')
    })
  })

  module('flag off', function (hooks) {
    setupBenchdog(hooks, { 'new-checkout': false })

    test('sends the user to the other route', async function () {
      await visit('/checkout')
      const home = new HomePage(ember())
      await home.expectReady()
      await home.assertPathname('/')
      await new CheckoutPage(ember()).should.be.absent()
    })
  })
})
