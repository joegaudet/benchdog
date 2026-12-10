import Application from 'docs-app/app'
import config from 'docs-app/config/environment'
import * as QUnit from 'qunit'
import { setApplication } from '@ember/test-helpers'
import { setup } from 'qunit-dom'
import { configure } from '@harnessed-ts/core'
import { install } from '@harnessed-ts/qunit'
import '@harnessed-ts/should/register'
import { start as qunitStart, setupEmberOnerrorValidation } from 'ember-qunit'

// The harnessed matchers and the `should` assertions, once for all test files.
// `testId('x')` finds `data-test-x`.
install(QUnit)
configure({ testIdAttribute: 'data-test-*' })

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
