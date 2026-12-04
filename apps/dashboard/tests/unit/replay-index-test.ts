import { module, test } from 'qunit'
import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'

import { HERO_START, heroReplayEvents } from 'benchdog-dashboard/demo-replay'
import { ReplayClock } from 'benchdog-dashboard/replay-clock'
import type { ReplayDriver } from 'benchdog-dashboard/replay-clock'
import { ReplayIndex, clockText, timeWords } from 'benchdog-dashboard/replay-index'
import type { DataGap } from 'benchdog-dashboard/replay-index'

/** A fake rrweb Replayer: the test sets the time that it gives. */
class FakeDriver implements ReplayDriver {
  now = 0
  calls: string[] = []
  play(t?: number) {
    this.now = t ?? this.now
    this.calls.push(`play ${t}`)
  }
  pause(t?: number) {
    this.now = t ?? this.now
    this.calls.push(`pause ${t}`)
  }
  getCurrentTime() {
    return this.now
  }
  setConfig(config: { speed?: number }) {
    this.calls.push(`speed ${config.speed}`)
  }
}

/** The index and the clock of one replay, as a harness: each result as plain text. */
class ReplayModelHarness extends ComponentHarness {
  static create(events = heroReplayEvents(), gaps: DataGap[] = []): ReplayModelHarness {
    const h = new ReplayModelHarness({ driver: 'none' })
    h.index = new ReplayIndex(events, gaps)
    h.clock = new ReplayClock(h.index)
    h.clock.attach(h.driver)
    return h
  }

  index!: ReplayIndex
  clock!: ReplayClock
  driver = new FakeDriver()

  async duration(): Promise<string> {
    return clockText(this.index.duration)
  }

  /** The rows of a list as `<mm:ss.s> <text>`. */
  async rows(list: 'activity' | 'console' | 'network' | 'errors'): Promise<string[]> {
    return this.index[list].map(r => `${clockText(r.time)} ${r.text}`)
  }

  /** The markers as `<kind> <mm:ss.s>`. */
  async markers(kind?: string): Promise<string[]> {
    return this.index.markers
      .filter(m => !kind || m.kind === kind)
      .map(m => `${m.kind} ${clockText(m.time)}`)
  }

  async urlAt(seconds: number): Promise<string> {
    return this.index.urlAt(seconds * 1000)
  }

  async inactive(): Promise<string[]> {
    return this.index.inactive.map(p => `${clockText(p.from)}-${clockText(p.to)}`)
  }

  async gaps(): Promise<string[]> {
    return this.index.gaps.map(p => `${clockText(p.from)}-${clockText(p.to)}`)
  }

  async words(ms: number): Promise<string> {
    return timeWords(ms)
  }

  async time(): Promise<string> {
    return clockText(this.clock.time)
  }

  async message(): Promise<string> {
    return this.clock.message
  }

  /** Clicks "Next signal": the row and the tab that it selects, or `none`. */
  async nextSignal(): Promise<string> {
    const next = this.clock.nextSignal()
    return next ? `${clockText(this.clock.time)} ${next.tab} ${next.rowId}` : 'none'
  }

  async seek(seconds: number): Promise<void> {
    this.clock.seek(seconds * 1000)
  }

  async play(): Promise<void> {
    this.clock.play()
  }

  /** The Replayer plays on to a time, and the player reads it on the next frame. */
  async playTo(seconds: number): Promise<void> {
    this.driver.now = seconds * 1000
    this.clock.tick()
  }

  async frameVersion(): Promise<number> {
    return this.clock.frameVersion
  }

  async pause(): Promise<void> {
    this.clock.pause()
  }

  async playing(): Promise<boolean> {
    return this.clock.playing
  }
}
Harness({ host: testId('replay-model') as Selector })(
  ReplayModelHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

module('Unit | replay index and clock', function () {
  test('reads the hero replay: its rows, markers and the URL at each time', async function () {
    const h = ReplayModelHarness.create()
    await h.duration().should.equal('01:42.0')
    await h.markers('error').should.eql(['error 00:56.4'])
    await h.markers('signal').should.eql(['signal 00:58.2'])
    await h.urlAt(10).should.equal('https://shop.example/checkout')
    await h.urlAt(95.1).should.equal('https://shop.example/account/orders')
    await h.rows('errors').should.eql(['00:56.4 CardError: Your card was declined.'])
    await h.rows('activity').should.include('00:53.0 Click [data-test-place-order] → 2 requests')
    await h.rows('activity').should.include('00:56.4 State checkout: paying.failed')
    await h.rows('activity').should.include('00:18.3 Input [data-test-card-number] · value masked')
    await h
      .rows('console')
      .should.eql([
        '00:00.5 [checkout] mounted {"step":"address","items":3}',
        '00:18.4 Stripe.js: card element is deprecated, use the payment element',
        '00:53.1 [checkout] submit {"total":128.4,"email":"[REDACTED]"}',
        '00:56.4 Uncaught (in promise) CardError: Your card was declined.',
        '01:12.8 [checkout] edit card',
      ])
    await h.inactive().should.eql(['00:22.0-00:52.0', '00:59.6-01:10.0', '01:30.0-01:41.9'])
  })

  test('says the time in words for the slider, and as mm:ss.s', async function () {
    const h = ReplayModelHarness.create()
    await h.words(35_000).should.equal('35 seconds')
    await h.words(102_000).should.equal('1 minute 42 seconds')
    await h.words(60_000).should.equal('1 minute')
    await h.words(1_000).should.equal('1 second')
  })

  test('next signal pauses 5 s before the next error, failed request or frustration signal', async function () {
    const h = ReplayModelHarness.create()
    await h.seek(10)
    await h.nextSignal().should.equal('00:50.1 network 00f067aa0ba902b7')
    await h.nextSignal().should.equal('00:51.4 errors error-56400')
    await h.nextSignal().should.equal('00:53.2 activity signal-rage-58200')
  })

  test('skips 30 s with no input, and plays on from its end', async function () {
    const h = ReplayModelHarness.create()
    await h.seek(20)
    await h.play()
    await h.playTo(22.5)
    await h.time().should.equal('00:52.0')
    await h.message().should.equal('Skipping inactivity')
    await h.playTo(52.4)
    await h.message().should.equal('')
    await h.playing().should.be.true()
  })

  test('shades a gap of missing chunks', async function () {
    const h = ReplayModelHarness.create(heroReplayEvents(), [
      { from: HERO_START + 30_000, to: HERO_START + 35_000 },
    ])
    await h.gaps().should.eql(['00:30.0-00:35.0'])
  })

  test('the frame version changes at a pause or a seek, not while it plays (FR-10)', async function () {
    const h = ReplayModelHarness.create()
    const start = await h.frameVersion()
    await h.play()
    await h.playTo(5)
    await h.playTo(6)
    await h.frameVersion().should.equal(start)
    await h.pause()
    await h.frameVersion().should.equal(start + 1)
    await h.seek(30)
    await h.frameVersion().should.equal(start + 2)
  })
})
