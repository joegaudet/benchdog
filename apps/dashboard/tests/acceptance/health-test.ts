import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'

import { GuardHealthHarness } from '../harnesses/observe.ts'
import { auditA11y, setupBackend } from '../helpers.ts'

const FLAG = 'tracker.story-stick'

module('Acceptance | health', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  test('the Health page shows each guard of a rollout with its state', async function (assert) {
    // At 0%: the seed does not move the exposure, so the guard reads the samples of this minute.
    await backend().seed('development', { key: FLAG })
    await backend().metrics.putGuard('development', {
      id: 'errors',
      flag: FLAG,
      metric: 'client.errors',
      control: 'off',
      maxIncrease: 0.2,
      minCount: 100,
      windowMinutes: 60,
      action: 'halt',
    })
    const at = new Date().toISOString()
    await backend().metrics.record('development', [
      { flag: FLAG, variation: 'on', metric: 'client.errors', count: 200, sum: 30, at },
      { flag: FLAG, variation: 'off', metric: 'client.errors', count: 200, sum: 10, at },
    ])
    await visit('/health')
    const health = new GuardHealthHarness(ember())
    await health
      .guards()
      .should.eql(['errors tracker.story-stick client.errors Breach on 0.15 off 0.05 Halt'])
    await auditA11y(assert)
  })

  test('the Health page says when the backend keeps no metrics', async function (assert) {
    backend().noMetrics = true
    await visit('/health')
    assert.dom('[data-test-no-metrics]').exists()
  })
})
