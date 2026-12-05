import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'

import { HERO_CLICK_SPAN, HERO_ORDER_SPAN, HERO_TRACE } from 'benchdog-dashboard/demo-replay'
import { auditA11y, setColorScheme, setupBackend } from '../helpers.ts'
import { DashboardPageHarness, TracePanelHarness } from '../harnesses/observe.ts'
import { ingestHeroSession, ingestOrderTrace } from '../replay-fixture.ts'

const page = () => new DashboardPageHarness(ember())
const inspector = () => page().inspector()
const player = () => page().player()
const panel = () => new TracePanelHarness(ember())

// Phase 31c, WI-11: the two-way links between the replay and the trace viewer (FR-16).
module('Acceptance | replay and trace links', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  test('a request row opens the trace page at its span', async function (assert) {
    const start = ingestHeroSession(backend().observe)
    ingestOrderTrace(backend().observe, start)
    await visit(`/replays/replay-checkout?tab=network&row=${HERO_ORDER_SPAN}`)
    // FR-18: "Open trace" opens the trace beside the replay; "Open full page" opens the page.
    await inspector().openTrace('Network', 'name', '/orders')
    await panel().openFullPage()
    await page().url().should.equal(`/traces/${HERO_TRACE}?span=${HERO_ORDER_SPAN}`)
    await page().waterfall().selected().should.equal('POST /orders')
    await page().waterfall().selectedInView().should.be.true()
    await auditA11y(assert)
  })

  test('the trace page opens the replay at the selected span, with its row', async function () {
    const start = ingestHeroSession(backend().observe)
    ingestOrderTrace(backend().observe, start)
    await visit(`/traces/${HERO_TRACE}?span=${HERO_ORDER_SPAN}`)
    await page().follow('Watch the replay')
    await player().time().should.equal('00:50.1 / 01:42.0')
    await inspector().openTab().should.equal('Network')
    await page()
      .url()
      .should.match(new RegExp(`row=${HERO_ORDER_SPAN}`))
    await inspector()
      .currentRow('Network')
      .should.match(/^00:50\.0 |^00:21\.2 |/)
  })

  test('a click row opens the trace page with its root span selected', async function () {
    const start = ingestHeroSession(backend().observe)
    ingestOrderTrace(backend().observe, start)
    await visit('/replays/replay-checkout')
    await inspector().openTrace('Activity', 'event', 'Click [data-test-place-order] → 2 requests')
    await panel().openFullPage()
    await page().url().should.equal(`/traces/${HERO_TRACE}?span=${HERO_CLICK_SPAN}`)
    await page().waterfall().selected().should.equal('click [data-test-place-order]')
  })

  test('says why "Open trace" is off when the backend did not keep the trace', async function () {
    const start = ingestHeroSession(backend().observe)
    ingestOrderTrace(backend().observe, start)
    await visit('/replays/replay-checkout?tab=network')
    await inspector().traceAction('Network', 'name', '/orders').should.equal('link')
    await inspector()
      .traceAction('Network', 'name', '/cart')
      .should.equal('off: The trace is not kept (sampling or retention)')
    await inspector().traceAction('Network', 'name', '/checkout').should.equal('none')
  })

  // WI-15: an "Open trace" that is on and one that is off look different in both themes.
  for (const scheme of ['light', 'dark'] as const) {
    test(`in the ${scheme} theme, an on link has the accent and an underline; an off link has the muted color, an icon and a tooltip`, async function () {
      const start = ingestHeroSession(backend().observe)
      ingestOrderTrace(backend().observe, start)
      setColorScheme(scheme)
      try {
        await visit('/replays/replay-checkout?tab=network')
        await inspector()
          .traceLinkLook('Network', 'name', '/orders')
          .should.eql({ color: 'accent', underline: true, icon: false, tooltip: '' })
        await inspector().traceLinkLook('Network', 'name', '/cart').should.eql({
          color: 'muted',
          underline: false,
          icon: true,
          tooltip: 'The trace is not kept (sampling or retention)',
        })
      } finally {
        setColorScheme('light')
      }
    })
  }

  test('a span that is not in the trace selects nothing, with no error', async function () {
    const start = ingestHeroSession(backend().observe)
    ingestOrderTrace(backend().observe, start)
    await visit(`/traces/${HERO_TRACE}?span=ffffffffffffffff`)
    await page().waterfall().selected().should.equal('')
    await page().heading().should.equal('POST /orders')
  })

  test('"Watch at this span" opens the replay 5 s before the span', async function () {
    const start = ingestHeroSession(backend().observe)
    ingestOrderTrace(backend().observe, start)
    await visit(`/traces/${HERO_TRACE}`)
    await page().waterfall().watchAtSpan('click [data-test-place-order]')
    await player().time().should.equal('00:48.0 / 01:42.0')
    await inspector().openTab().should.equal('Activity')
  })
})
