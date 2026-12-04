import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'

import { heroReplayEvents, longReplayEvents, pageLoadEvents } from 'benchdog-dashboard/demo-replay'
import { auditA11y, setupBackend } from '../helpers.ts'
import { DashboardPageHarness } from '../harnesses/observe.ts'
import { ingestHeroSession, ingestReplay } from '../replay-fixture.ts'

const page = () => new DashboardPageHarness(ember())
const player = () => page().player()

const resource = {
  attributes: [
    { key: 'deployment.environment.name', value: { stringValue: 'development' } },
    { key: 'service.name', value: { stringValue: 'shop-web' } },
    { key: 'service.version', value: { stringValue: '2026.12.4' } },
  ],
}

// Phase 31c, WI-5: the player of the Replay Inspector PRD (FR-1 to FR-5, FR-13, NFR-1, NFR-4).
module('Acceptance | replay player', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  hooks.beforeEach(function () {
    try {
      localStorage.removeItem('benchdog.replay.speed')
      localStorage.removeItem('benchdog.replay.skip')
    } catch {
      // No storage.
    }
  })

  test('opens paused at t, with the URL bar, the facts and the page loads of the session', async function (assert) {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout?t=58.2&tab=network')
    await player().ready().should.be.true()
    await player().button().should.equal('Play')
    await player().time().should.equal('00:58.2 / 01:42.0')
    await player().url().should.equal('https://shop.example/checkout')
    await player()
      .scale()
      .should.match(/^1440 × 900 · \d+%$/)
    await page().heading().should.equal('Replay of user:1042')
    await page().textOf('fact').should.equal('Page load 2 of 3 in session s-81c2')
    await page().replayFacts().should.include('1 error 1 failed request 1 rage click')
    await page().replayFacts().should.include('Release 2026.12.4')
    await player().pressOnTimeline('End')
    await player().url().should.equal('https://shop.example/account/orders')
    await auditA11y(assert)
  })

  test('opens at 00:00 for a t after the end or a t that is not a number', async function () {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout?t=999')
    await player().time().should.equal('00:00.0 / 01:42.0')
    await visit('/replays/replay-checkout?t=abc')
    await player().time().should.equal('00:00.0 / 01:42.0')
  })

  test('says when a replay is gone or has no first snapshot', async function () {
    await visit('/replays/nope')
    await page()
      .textOf('stage-message')
      .should.equal('This replay was deleted or is older than 30 days')
    const start = Date.now() - 3_600_000
    ingestReplay(
      backend().observe,
      'no-snapshot',
      heroReplayEvents(start).filter(e => (e as { type: number }).type !== 2),
    )
    await visit('/replays/no-snapshot')
    await player().stageMessage().should.equal('This replay has no first snapshot')
  })

  test('marks the error and the rage click on the timeline, with a tooltip', async function () {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout')
    await player().markers('error').should.eql(['00:56.4 · CardError: Your card was declined.'])
    await player()
      .markers('signal')
      .should.eql(['00:58.2 · Rage click [data-test-place-order] × 5'])
    await player().markers('failed').should.eql(['00:55.1 · POST /orders 402'])
    await player().hoverMarker('error').should.equal('00:56.4 · CardError: Your card was declined.')
    await player().shades().should.include('No activity')
  })

  test('shades a gap of missing chunks', async function () {
    const start = Date.now() - 3_600_000
    ingestReplay(backend().observe, 'gappy', longReplayEvents(start, 1, 0.1), { skip: [2] })
    await visit('/replays/gappy')
    await player().shades().should.include('Data missing for 5 s')
  })

  test('goes to 40% on a click of the timeline, and keeps the play state', async function () {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout')
    await player().clickTimelineAt(0.4)
    await player()
      .time()
      .should.match(/^00:40\.[78] \/ 01:42\.0$/)
    await player().button().should.equal('Play')
  })

  test('takes the keys only with focus in the player (FR-4)', async function () {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout?t=30')
    await player().pressOnTimeline('ArrowRight')
    await player().time().should.equal('00:35.0 / 01:42.0')
    await player().sliderText().should.equal('35 seconds of 1 minute 42 seconds')
    await player().pressOnTimeline('l')
    await player().time().should.equal('00:45.0 / 01:42.0')
    await player().pressOnTimeline('j')
    await player().time().should.equal('00:35.0 / 01:42.0')
    await player().pressOnTimeline('Home')
    await player().time().should.equal('00:00.0 / 01:42.0')
    await player().pressOnTimeline('>')
    await player().speed().should.equal('2×')
    await player().pressOnTimeline('<')
    await player().speed().should.equal('1×')
    await player()
      .keys()
      .should.match(/Space or K Play or pause .*N The next signal/)
  })

  test('next signal pauses 5 s before the failed request, then before the error', async function () {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout?t=10')
    await player().nextSignal()
    await player().time().should.equal('00:50.1 / 01:42.0')
    await page()
      .url()
      .should.match(/tab=network/)
    await page()
      .url()
      .should.match(/row=00f067aa0ba902b7/)
    await player().nextSignal()
    await player().time().should.equal('00:51.4 / 01:42.0')
  })

  test('keeps the speed for the next replay, and skips inactivity by default', async function () {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout')
    await player().skipInactivity().should.be.true()
    await player().setSpeed('4×')
    await visit('/replays/replay-orders')
    await player().speed().should.equal('4×')
  })

  test('offers the next page load at the end, and opens it at 00:00', async function () {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout')
    await player().pressOnTimeline('End')
    await page().submit('Play the next page load')
    await page().textOf('fact').should.equal('Page load 3 of 3 in session s-81c2')
    await player().button().should.equal('Pause')
  })

  test('ends the timeline with the reason when the user took back consent', async function () {
    const start = Date.now() - 3_600_000
    const events = pageLoadEvents(start, 'https://shop.example/cart', 1, 'Cart').map(e =>
      (e as { data?: { payload?: { kind?: string } } }).data?.payload?.kind === 'stop'
        ? {
            ...(e as object),
            data: { tag: 'benchdog', payload: { kind: 'stop', reason: 'consent' } },
          }
        : e,
    )
    ingestReplay(backend().observe, 'withdrawn', events)
    await visit('/replays/withdrawn')
    await player().endNote().should.equal('Recording stopped: consent withdrawn')
  })

  test('opens from an issue 5 s before the error, with the Errors tab', async function () {
    const start = ingestHeroSession(backend().observe)
    backend().observe.ingestLogs({
      resourceLogs: [
        {
          resource,
          scopeLogs: [
            {
              logRecords: [
                {
                  timeUnixNano: `${BigInt(start + 56_400) * 1_000_000n}`,
                  severityText: 'ERROR',
                  severityNumber: 17,
                  attributes: [
                    { key: 'exception.type', value: { stringValue: 'CardError' } },
                    { key: 'exception.message', value: { stringValue: 'Your card was declined.' } },
                    { key: 'benchdog.fingerprint', value: { stringValue: 'f'.repeat(64) } },
                    { key: 'benchdog.replay.id', value: { stringValue: 'replay-checkout' } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })
    await visit(`/issues/${'f'.repeat(64)}`)
    await page().follow('Watch the replay')
    await player().time().should.equal('00:51.4 / 01:42.0')
    await page()
      .url()
      .should.match(/tab=errors/)
  })

  // NFR-1: a replay of 10 minutes and 5 MB of events.
  test('shows the first frame of a 10-minute replay in 2 s, and a seek to 09:00 in 300 ms', async function () {
    const start = Date.now() - 3_600_000
    ingestReplay(backend().observe, 'long', longReplayEvents(start, 10, 5))
    await page().firstFrameP95('/replays/long', 20).should.be.below(2001)
    await player().time().should.equal('00:00.0 / 10:00.0')
    await player().seekMs(0.9).should.be.below(301)
    // A click lands on a whole pixel: 09:00 to the nearest 0.2 s.
    await player()
      .time()
      .should.match(/^(08:59\.[89]|09:00\.[01]) \/ 10:00\.0$/)
  })
})
