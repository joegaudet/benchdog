import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'

import {
  DEMO_TRACE_ID,
  demoSpanId,
  demoTraceLogs,
  demoTraceOtlp,
  demoTraceSpans,
} from 'benchdog-dashboard/demo-trace'
import { auditA11y, setupBackend } from '../helpers.ts'
import { LogsPageHarness } from '../harnesses/trace.ts'

const SHA = '3f9a2c1d8e7b6a5c4d3e2f1a0b9c8d7e6f5a4b3c'
const logs = () => new LogsPageHarness(ember())

// Phase 31d, WI-12: the Code column, the log detail and the search fields (FR-17).
module('Acceptance | log detail', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  hooks.beforeEach(function () {
    const start = Date.now() - 60_000
    const otlp = demoTraceOtlp(
      demoTraceSpans(DEMO_TRACE_ID, start),
      demoTraceLogs(DEMO_TRACE_ID, start),
      'development',
    )
    backend().observe.ingestTraces(otlp.traces)
    backend().observe.ingestLogs(otlp.logs)
  })

  test('the Code column links each record to its line of code (FR-17)', async function (assert) {
    await visit('/logs')
    await logs().codeColumn().should.include('app/services/payment_service.rb:26')
    await logs()
      .codeLink('app/services/payment_service.rb:26')
      .should.equal(`https://github.com/alder/shop/blob/${SHA}/app/services/payment_service.rb#L26`)
    await auditA11y(assert)
  })

  test('a click on a record opens its detail: written by, the span and the trace (FR-17)', async function (assert) {
    await visit('/logs')
    await logs().open('Card declined for order 10481')
    await logs().detailTitle().should.equal('Card declined for order 10481')
    await logs()
      .writtenBy()
      .should.equal('Written by PaymentService#charge app/services/payment_service.rb:26')
    await logs().detailFacts().should.include('WARN')
    await logs().detailFacts().should.include('shop-api')
    await logs().detailFacts().should.include('Release 1.2')
    await logs()
      .spanLink()
      .should.equal(`Span PaymentService.charge|/traces/${DEMO_TRACE_ID}?span=${demoSpanId('a9')}`)
    await logs().attributes().should.include('code.line.number=26')
    await auditA11y(assert)
  })

  test('the search takes code:, span: and trace: (FR-17)', async function () {
    await visit('/logs')
    await logs().search('code:app/services/payment_service.rb:26')
    await logs().messages().should.eql(['Card declined for order 10481'])
    await logs().search(`span:${demoSpanId('a9')}`)
    await logs()
      .messages()
      .should.eql(['PaymentDeclined: card_declined', 'Card declined for order 10481'])
    await logs().search(`trace:${DEMO_TRACE_ID} shop-notify`)
    await logs().messages().should.eql([])
    await logs().search(`trace:${DEMO_TRACE_ID} email`)
    await logs()
      .messages()
      .should.eql(['Email sent: payment_failed', 'PaymentFailedJob: email queued for order 10481'])
  })
})
