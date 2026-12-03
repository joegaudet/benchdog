import Application from 'benchdog-dashboard/app'
import config from 'benchdog-dashboard/config/environment'
import * as QUnit from 'qunit'
import { setApplication } from '@ember/test-helpers'
import { setup } from 'qunit-dom'
import { start as qunitStart, setupEmberOnerrorValidation } from 'ember-qunit'
import '@harnessed-ts/should/register'

export function start() {
  setApplication(Application.create(config.APP))
  setup(QUnit.assert)
  // A `.should` check throws when it fails, but it does not count as a QUnit assertion when it
  // passes. Thus a test with only `.should` checks must accept zero QUnit assertions.
  QUnit.hooks.afterEach(function (assert) {
    if ((QUnit.config.current as { assertions: unknown[] }).assertions.length === 0)
      assert.expect(0)
  })
  setupEmberOnerrorValidation()
  qunitStart()
}
