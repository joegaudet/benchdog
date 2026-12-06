import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'

import {
  CARD_ERROR_ISSUE,
  DEMO_TRACE_ID,
  demoSpanId,
  demoTraceLogs,
  demoTraceOtlp,
  demoTraceSpans,
} from 'benchdog-dashboard/demo-trace'
import { auditA11y, setupBackend } from '../helpers.ts'
import { IssuePageHarness, TraceViewHarness } from '../harnesses/trace.ts'

const SHA = '3f9a2c1d8e7b6a5c4d3e2f1a0b9c8d7e6f5a4b3c'
const page = () => new IssuePageHarness(ember())
const view = () => new TraceViewHarness(ember())

// Phase 31d, WI-11: the code link and the stack view (FR-15, FR-16 of the code links PRD).
module('Acceptance | code links', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  hooks.beforeEach(async function () {
    const start = Date.now() - 60_000
    const otlp = demoTraceOtlp(
      demoTraceSpans(DEMO_TRACE_ID, start),
      demoTraceLogs(DEMO_TRACE_ID, start),
      'development',
    )
    backend().observe.ingestTraces(otlp.traces)
    backend().observe.ingestLogs(otlp.logs)
    const audit = { actor: { id: 'alice' }, reason: 'Path maps', source: 'dashboard' as const }
    for (const [service, from, to] of [
      ['shop-web', 'src/', 'web/src/'],
      ['shop-api', 'app/', 'api/app/'],
    ] as const) {
      await backend().observeConfig.write(
        'development',
        {
          kind: 'release',
          release: {
            release: '1.2',
            service,
            pathMaps: [{ from, to }],
            updatedAt: new Date().toISOString(),
          },
        },
        audit,
      )
    }
  })

  test('the stack shows the in-app frames with code links, and the backend cause (FR-15, FR-16)', async function (assert) {
    await visit(`/issues/${CARD_ERROR_ISSUE}`)
    const stack = page().stack()
    await stack.mode().should.equal('In app')
    await stack
      .frames()
      .should.eql([
        'placeOrder web/src/checkout/checkout.ts:88 in app',
        'onPlaceOrder web/src/checkout/checkout.ts:71 in app',
        '9 frames in node_modules (ember-source, @glimmer/runtime)',
      ])
    await stack.context().should.eql(['85', '86', '87', '88 hit', '89'])
    await stack
      .hostLink('placeOrder')
      .should.equal(`https://github.com/alder/shop/blob/${SHA}/web/src/checkout/checkout.ts#L88`)
    await stack
      .causeTitles()
      .should.eql([
        'Caused by a backend error in the same trace: PaymentDeclined: card_declined (shop-api)',
      ])
    await stack
      .causeFrames()
      .should.eql([
        'PaymentService#charge api/app/services/payment_service.rb:27 in app',
        'OrdersController#create api/app/controllers/orders_controller.rb:48 in app',
        '23 frames in gems (actionpack, stripe)',
      ])
    await stack
      .hostLink('PaymentService#charge')
      .should.equal(
        `https://github.com/alder/shop/blob/${SHA}/api/app/services/payment_service.rb#L27`,
      )
    await auditA11y(assert)
  })

  test('"All frames" shows the library frames, and "Raw" the stack text (FR-16)', async function () {
    await visit(`/issues/${CARD_ERROR_ISSUE}`)
    await page().stack().setMode('All frames')
    await page().stack().frames().should.have.length(11)
    await page().stack().setMode('Raw')
    await page().stack().raw().should.contain('CardError: Your card was declined.')
  })

  test('the Code links box shows the repository and the commit, and keeps the editor (FR-15)', async function () {
    await visit(`/issues/${CARD_ERROR_ISSUE}`)
    await page()
      .codeLinks()
      .should.eql([
        'Repository github.com/alder/shop',
        `Commit ${SHA.slice(0, 7)}`,
        'Path map src/ → web/src/',
      ])
    await page().setEditorFolder('/Users/you/alder/shop')
    await page()
      .stack()
      .editorLink('placeOrder')
      .should.equal('vscode://file/Users/you/alder/shop/web/src/checkout/checkout.ts:88')
  })

  test('the span panel links the code origin, and its Errors tab shows the stack (FR-5, FR-15)', async function () {
    await visit(`/traces/${DEMO_TRACE_ID}?span=${demoSpanId('a9')}`)
    await view()
      .panel()
      .originLink()
      .should.equal(
        `https://github.com/alder/shop/blob/${SHA}/api/app/services/payment_service.rb#L18`,
      )
    await view().panel().open('Errors')
    await view()
      .panel()
      .stack()
      .frames()
      .should.eql([
        'PaymentService#charge api/app/services/payment_service.rb:27 in app',
        'OrdersController#create api/app/controllers/orders_controller.rb:48 in app',
        '23 frames in gems (actionpack, stripe)',
      ])
  })
})
