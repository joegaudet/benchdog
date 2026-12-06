import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { currentURL, visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'

import {
  DEMO_TRACE_ID,
  demoSpanId,
  demoTraceLogs,
  demoTraceOtlp,
  demoTraceSpans,
} from 'benchdog-dashboard/demo-trace'
import { auditA11y, setupBackend } from '../helpers.ts'
import { TraceViewHarness } from '../harnesses/trace.ts'

const view = () => new TraceViewHarness(ember())
const CHARGE = demoSpanId('a9')

// Phase 31d, WI-8: the trace page shell (FR-1, FR-5 of the code links PRD).
module('Acceptance | trace view', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  hooks.beforeEach(function () {
    // The trace started one minute ago, so the log search of the trace day finds its logs.
    const start = Date.now() - 60_000
    const otlp = demoTraceOtlp(
      demoTraceSpans(DEMO_TRACE_ID, start),
      demoTraceLogs(DEMO_TRACE_ID, start),
      'development',
    )
    backend().observe.ingestTraces(otlp.traces)
    backend().observe.ingestLogs(otlp.logs)
  })

  test('the header and the service legend (FR-1)', async function (assert) {
    await visit(`/traces/${DEMO_TRACE_ID}`)
    await view().title().should.equal('POST /orders')
    await view().titleService().should.equal('shop-web')
    await view().status().should.equal('402 · 4 error spans')
    await view().facts().should.include('1.05 s total')
    await view().facts().should.include('15 spans')
    await view().facts().should.include('6 services')
    await view().facts().should.include('Release 1.2 (3f9a2c1)')
    await view()
      .commitLink()
      .should.equal('https://github.com/alder/shop/commit/3f9a2c1d8e7b6a5c4d3e2f1a0b9c8d7e6f5a4b3c')
    await view().facts().should.include('user:1042')
    await view()
      .legend()
      .should.eql([
        'api.stripe.com 63%',
        'shop-web 9%',
        'shop-worker 8%',
        'shop-api 8%',
        'shop-recs 6%',
        'shop-notify 6%',
      ])
    await auditA11y(assert)
  })

  test('the span panel shows the selected span, and the URL keeps it (FR-5)', async function (assert) {
    await visit(`/traces/${DEMO_TRACE_ID}?span=${CHARGE}`)
    const panel = view().panel()
    await panel.name().should.equal('PaymentService.charge')
    await panel
      .summary()
      .should.equal('shop-api · internal · 725 ms (self 35 ms) · starts at 135 ms · Error')
    await panel.tabs().should.eql(['Overview', 'Attributes 4', 'Errors 1', 'Logs 2'])
    await panel
      .sections()
      .should.eql(['Code origin', 'Exception', 'Logs of this span', 'Attributes'])
    await panel.origin().should.equal('PaymentService#charge app/services/payment_service.rb:18')
    await panel.exception().should.equal('PaymentDeclined: card_declined')
    await panel
      .logs()
      .should.eql(['WARN Card declined for order 10481', 'ERROR PaymentDeclined: card_declined'])
    await auditA11y(assert)
    await view().pick('POST /v1/payment_intents')
    await panel.name().should.equal('POST /v1/payment_intents')
    await panel
      .summary()
      .should.equal(
        'api.stripe.com · client · 690 ms (self 690 ms) · starts at 140 ms · from shop-api · Error',
      )
    assert.strictEqual(currentURL(), `/traces/${DEMO_TRACE_ID}?span=${demoSpanId('aa')}`)
  })

  test('a span with no code origin, no error and no logs shows its attributes only (FR-5)', async function () {
    await visit(`/traces/${DEMO_TRACE_ID}?span=${demoSpanId('a4')}`)
    await view().panel().sections().should.eql(['Attributes'])
    await view().panel().tabs().should.eql(['Overview', 'Attributes 2', 'Errors 0', 'Logs 0'])
  })

  test('the attributes in groups by prefix (FR-5)', async function () {
    await visit(`/traces/${DEMO_TRACE_ID}?span=${CHARGE}`)
    await view().panel().open('Attributes')
    await view()
      .panel()
      .attributeGroups()
      .should.eql([
        'code: code.file.path=app/services/payment_service.rb, code.function.name=PaymentService#charge, code.line.number=18',
        'benchdog.flag: benchdog.flag.new-checkout=two-step',
      ])
  })

  test('with no span param, the panel shows the root span', async function () {
    await visit(`/traces/${DEMO_TRACE_ID}`)
    await view().panel().name().should.equal('click [data-test-place-order]')
  })
})
