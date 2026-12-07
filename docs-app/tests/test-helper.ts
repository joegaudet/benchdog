import Application from 'docs-app/app'
import config from 'docs-app/config/environment'
import * as QUnit from 'qunit'
import { setApplication } from '@ember/test-helpers'
import { setup } from 'qunit-dom'
import { start as qunitStart, setupEmberOnerrorValidation } from 'ember-qunit'
import { configure } from '@harnessed-ts/core'
import '@harnessed-ts/should/register'

export function start() {
  setApplication(Application.create(config.APP))
  setup(QUnit.assert)
  // The guide names its test elements `data-test-<name>`, so `testId('actor')` finds them.
  configure({ testIdAttribute: 'data-test-*' })
  // A `.should` check throws when it fails, but it does not count as a QUnit assertion when it
  // passes. Thus a test with only `.should` checks must accept zero QUnit assertions.
  QUnit.hooks.afterEach(function (assert) {
    if ((QUnit.config.current as { assertions: unknown[] }).assertions.length === 0)
      assert.expect(0)
  })
  setupEmberOnerrorValidation()
  qunitStart()
}
