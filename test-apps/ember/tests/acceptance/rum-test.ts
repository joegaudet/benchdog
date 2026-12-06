import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { visit } from '@ember/test-helpers'
import type { TestContext } from '@ember/test-helpers'
import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { instrumentRum } from '@benchdog-ts/ember'
import type { RumLike } from '@benchdog-ts/ember'
import { setupBenchdog } from '@benchdog-ts/ember/test-support'

/** A RUM core that keeps the calls of the Ember instrumentation, as a harness. */
class RumRecorderHarness extends ComponentHarness {
  static create(): RumRecorderHarness {
    return new RumRecorderHarness({ driver: 'none' })
  }

  calls: string[] = []
  rum: RumLike = {
    route: (to, from) => {
      this.calls.push(`route ${from ?? '-'} -> ${to}`)
      return () => void this.calls.push(`end ${to}`)
    },
    flagChecked: (key, variation) => void this.calls.push(`flag ${key}=${String(variation)}`),
  }

  async recorded(): Promise<string[]> {
    return [...this.calls]
  }
}
Harness({ host: testId('rum-recorder') as Selector })(
  RumRecorderHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

module('Acceptance | instrumentRum', function (hooks) {
  setupApplicationTest(hooks)
  setupBenchdog(hooks, { 'new-checkout': true })

  test('makes a route span for each transition, with the flag checks', async function (this: TestContext) {
    const recorder = RumRecorderHarness.create()
    const stop = instrumentRum(this.owner, recorder.rum)
    await visit('/')
    await visit('/checkout')
    stop()
    await recorder
      .recorded()
      .should.eql([
        'route - -> index',
        'end index',
        'route index -> checkout',
        'flag new-checkout=null',
        'end checkout',
      ])
  })
})
