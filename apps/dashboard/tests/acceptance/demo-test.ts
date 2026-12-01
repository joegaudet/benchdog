import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { click, fillIn, findAll, visit } from '@ember/test-helpers'

import type ApiService from 'benchdog-dashboard/services/api'

module('Acceptance | demo mode', function (hooks) {
  setupApplicationTest(hooks)

  hooks.beforeEach(async function () {
    const api = this.owner.lookup('service:api') as ApiService
    await api.startDemo()
  })

  test('runs the real API in the browser, with seeded flags', async function (assert) {
    await visit('/')
    assert.ok(findAll('[data-test-flag]').length >= 4, 'it shows the seeded flags')
    assert.dom('[data-test-flag="new-checkout"] [data-test-state]').hasText('25% of actors')
  })

  test('shows code references for some flags, and none for others', async function (assert) {
    await visit('/flags/new-checkout')
    assert.ok(findAll('[data-test-ref]').length > 0, 'it shows the seeded references')
    await visit('/flags/legacy-export')
    assert.dom('[data-test-references-empty]').hasText('No references found')
  })

  test('a change goes into the audit log', async function (assert) {
    await visit('/flags/new-checkout')
    await fillIn('[data-test-fw-field="percentageOfActors"] input', '75')
    await fillIn('[data-test-fw-field="reason"] input', 'Try the demo')
    await click('[data-test-fw-submit]')
    assert.dom('[data-test-state]').hasText('75% of actors')
    await visit('/audit')
    assert.dom('[data-test-chain="valid"]').exists()
    assert.dom('[data-test-entry]').includesText('Try the demo')
  })
})
