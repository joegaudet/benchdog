import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { BenchdogToolbar } from '@benchdog-ts/ember/toolbar'
import { ToolbarHarness, setupBenchdog } from '@benchdog-ts/ember/test-support'

module('Harnesses | ToolbarHarness', function (hooks) {
  setupRenderingTest(hooks)
  setupBenchdog(hooks, { 'new-checkout': false, theme: 'ocean' })

  test('reads the flags in the payload', async function () {
    await render(<template><BenchdogToolbar /></template>)
    const toolbar = new ToolbarHarness(ember())

    await toolbar.keys().should.eql(['new-checkout', 'theme'])
    await toolbar.flag('new-checkout').isOn().should.be.false()
    await toolbar.flag('new-checkout').value().should.equal(false)
    await toolbar.flag('theme').value().should.equal('ocean')
    await toolbar.flag('theme').isOverridden().should.be.false()
    await toolbar.canClearOverrides().should.be.false()
  })

  test('switches a boolean flag with an override, and clears the overrides', async function () {
    await render(<template><BenchdogToolbar /></template>)
    const toolbar = new ToolbarHarness(ember())
    const newCheckout = toolbar.flag('new-checkout')

    await newCheckout.toggle()
    await newCheckout.isOn().should.be.true()
    await newCheckout.isOverridden().should.be.true()
    await toolbar.canClearOverrides().should.be.true()

    await toolbar.clearOverrides()
    await newCheckout.isOn().should.be.false()
    await newCheckout.isOverridden().should.be.false()
  })

  test('is absent when no toolbar renders', async function () {
    await render(<template><p>No toolbar</p></template>)
    await new ToolbarHarness(ember()).should.be.absent()
  })
})
