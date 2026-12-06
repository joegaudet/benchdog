import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'

import { HERO_TRACE } from 'benchdog-dashboard/demo-replay'
import { auditA11y, setupBackend } from '../helpers.ts'
import { DashboardPageHarness, TracePanelHarness } from '../harnesses/observe.ts'
import { ingestHeroSession, ingestOrderTrace } from '../replay-fixture.ts'

const page = () => new DashboardPageHarness(ember())
const inspector = () => page().inspector()
const panel = () => new TracePanelHarness(ember())

// Phase 31d, WI-15: the replay trace panel follows the selection (FR-9 of the code links PRD).
module('Acceptance | replay trace panel follows the selection', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  test('a click on a row with a trace shows its trace, with no "Open trace" click (FR-9)', async function (assert) {
    const start = ingestHeroSession(backend().observe)
    ingestOrderTrace(backend().observe, start)
    await visit('/replays/replay-checkout?tab=network')
    await inspector().toggleTrace()
    await inspector().clickRow('Network', 'name', '/orders')
    await panel().traceId().should.equal(HERO_TRACE)
    await panel().view().should.equal('Flame graph')
    await panel().spanTitle().should.equal('POST /orders')
    await panel()
      .spanSummary()
      .should.match(/^shop-web · client · 1\.29 s/)
    await auditA11y(assert)
  })

  test('with no selected row, the panel shows the newest kept trace that started before the playhead (FR-9)', async function () {
    const start = ingestHeroSession(backend().observe)
    ingestOrderTrace(backend().observe, start)
    await visit('/replays/replay-checkout?tab=console&t=56')
    await inspector().toggleTrace()
    await panel().traceId().should.equal(HERO_TRACE)
    await panel().message().should.equal('')
    await visit('/replays/replay-checkout?tab=console&t=10')
    await panel().traceId().should.equal('')
    await panel()
      .message()
      .should.equal(
        'No trace started before the playhead. Select a row with a trace to see it here.',
      )
  })

  test('the panel switches to the waterfall, and a click on a bar selects its span (FR-9)', async function () {
    const start = ingestHeroSession(backend().observe)
    ingestOrderTrace(backend().observe, start)
    await visit('/replays/replay-checkout?tab=network')
    await inspector().toggleTrace()
    await inspector().clickRow('Network', 'name', '/orders')
    await panel().pickBar('Stripe charge')
    await panel().spanTitle().should.equal('Stripe charge')
    await panel().setView('Waterfall')
    await panel().waterfall().selected().should.equal('Stripe charge')
  })

  test('a document with no trace says why in the Network tab (FR-8)', async function () {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout?tab=network')
    await inspector()
      .noTrace('Network', 'name', '/checkout')
      .should.equal('No trace: the server sent no Server-Timing')
  })
})
