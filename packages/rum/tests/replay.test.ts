import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { createConsent } from '@benchdog-ts/client'
import type { Consent } from '@benchdog-ts/client'
import { record } from '@rrweb/record'
import { afterEach, describe, it } from 'vitest'

import { createRum } from '../src/index.js'
import type { Rum } from '../src/index.js'
import { maskOptions, startReplay } from '../src/replay.js'
import type { RecordFn, RecordOptions, Replay } from '../src/replay.js'

type Attr = { key: string; value: Record<string, unknown> }
interface Log {
  eventName?: string
  body?: { stringValue?: string }
  attributes: Attr[]
}

const value = (attrs: Attr[], key: string) => {
  const v = attrs.find(a => a.key === key)?.value
  return v ? String(Object.values(v)[0]) : '-'
}

const storage = () => {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  }
}

const consentTo = (replay: boolean): Consent => {
  const c = createConsent({
    storage: storage(),
    session: storage(),
    gtag: null,
    gpc: false,
    random: () => 'anon-1',
    fetch: async () => new Response(null),
  })
  void c.choose({ analytics: true, replay, marketing: false })
  return c
}

/** A RUM core and a replay in jsdom, with a fake rrweb that the test drives, as a harness. */
class ReplayHarness extends ComponentHarness {
  static create(replayConsent = true): ReplayHarness {
    const harness = new ReplayHarness({ driver: 'none' })
    harness.consent = consentTo(replayConsent)
    let n = 0
    harness.rum = createRum({
      endpoint: 'http://collector.test',
      service: 'shop',
      environment: 'production',
      consent: harness.consent,
      transport: (_path, body) => void harness.sent.push(JSON.parse(body)),
      random: bytes => (++n).toString(16).padStart(bytes * 2, '0'),
      observe: () => undefined,
      flushIntervalMs: 0,
    })
    return harness
  }

  rum!: Rum
  consent!: Consent
  replay: Replay | null = null
  sent: Record<string, unknown>[] = []
  options: RecordOptions | null = null
  stopped = false

  private fake: RecordFn = options => {
    this.options = options
    return () => void (this.stopped = true)
  }

  /** Starts the replay: `started <id>`, or `not started`. */
  async start(sample = 0.05): Promise<string> {
    this.replay = await startReplay(this.rum, {
      record: this.fake,
      random: () => sample,
      sampleRate: 0.1,
      chunkMs: 60_000,
      id: 'replay-1',
      unmask: ['[data-test-price]'],
    })
    return this.replay ? `started ${this.replay.id}` : 'not started'
  }

  /** rrweb emits events. */
  async emit(...events: unknown[]): Promise<void> {
    for (const e of events) this.options!.emit(e)
  }

  async flush(): Promise<void> {
    this.replay?.flush()
    this.rum.flush()
  }

  /** Each replay chunk as `<replay id> <seq> <events JSON>`. */
  async chunks(): Promise<string[]> {
    return this.logs()
      .filter(l => l.eventName === 'benchdog.replay')
      .map(
        l =>
          `${value(l.attributes, 'benchdog.replay.id')} ${value(l.attributes, 'benchdog.replay.seq')} ${l.body?.stringValue}`,
      )
  }

  /** The replay attributes of the spans, and of the error logs. */
  async replayIds(): Promise<string[]> {
    const spans = this.sent.flatMap(b =>
      ((b.resourceSpans ?? []) as { scopeSpans: { spans: { attributes: Attr[] }[] }[] }[]).flatMap(
        r => r.scopeSpans.flatMap(s => s.spans),
      ),
    )
    return [
      ...spans.map(
        s =>
          `span ${value(s.attributes, 'benchdog.replay')} ${value(s.attributes, 'benchdog.replay.id')}`,
      ),
      ...this.logs()
        .filter(l => value(l.attributes, 'benchdog.kind') === 'error')
        .map(l => `error ${value(l.attributes, 'benchdog.replay.id')}`),
    ]
  }

  async click(): Promise<void> {
    document.body.innerHTML = '<button data-test-pay data-click>Pay</button>'
    document.body.querySelector<HTMLElement>('[data-click]')!.click()
    await new Promise(resolve => setTimeout(resolve, 1100))
  }

  async throwError(): Promise<void> {
    window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('No user') }))
    await this.rum.settled()
  }

  async revokeReplay(): Promise<void> {
    await this.consent.choose({ analytics: true, replay: false, marketing: false })
  }

  async isStopped(): Promise<boolean> {
    return this.stopped
  }

  private logs(): Log[] {
    return this.sent.flatMap(b =>
      ((b.resourceLogs ?? []) as { scopeLogs: { logRecords: Log[] }[] }[]).flatMap(r =>
        r.scopeLogs.flatMap(s => s.logRecords),
      ),
    )
  }
}
Harness({ host: testId('benchdog-replay') as Selector })(
  ReplayHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

/** The masks on a page, with real rrweb in jsdom, as a harness. */
class MaskHarness extends ComponentHarness {
  static create(): MaskHarness {
    return new MaskHarness({ driver: 'none' })
  }

  /** The texts and the input values of the full snapshot of the page, in document order. */
  async snapshotTexts(html: string, unmask: string[]): Promise<string[]> {
    document.body.innerHTML = html
    const events: { type: number; data: { node?: unknown } }[] = []
    const stop = record({
      emit: event => void events.push(event as { type: number; data: { node?: unknown } }),
      ...maskOptions(unmask),
    })
    stop?.()
    const texts: string[] = []
    const walk = (node: {
      type?: number
      textContent?: string
      attributes?: { value?: string }
      childNodes?: unknown[]
    }) => {
      if (node.type === 3 && node.textContent?.trim()) texts.push(node.textContent.trim())
      if (node.attributes?.value !== undefined) texts.push(`value=${node.attributes.value}`)
      for (const child of node.childNodes ?? []) walk(child as typeof node)
    }
    // Type 2 is the full snapshot.
    walk(events.find(e => e.type === 2)!.data.node as Parameters<typeof walk>[0])
    return texts
  }
}
Harness({ host: testId('benchdog-replay-masks') as Selector })(
  MaskHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

let h: ReplayHarness | undefined
afterEach(() => {
  h?.replay?.stop()
  h?.rum.stop()
  h = undefined
  document.body.innerHTML = ''
})

describe('startReplay', () => {
  it('does not start, and loads nothing, with no replay consent or out of the sample', async () => {
    h = ReplayHarness.create(false)
    await h.start().should.equal('not started')
    h.rum.stop()
    h = ReplayHarness.create(true)
    await h.start(0.5).should.equal('not started')
  })

  it('sends the rrweb events in chunks, in order, through the RUM core', async () => {
    h = ReplayHarness.create()
    await h.start().should.equal('started replay-1')
    await h.emit({ type: 4 }, { type: 2 })
    await h.flush()
    await h.emit({ type: 3 })
    await h.flush()
    await h.chunks().should.eql(['replay-1 0 [{"type":4},{"type":2}]', 'replay-1 1 [{"type":3}]'])
  })

  it('puts the replay id on the spans and the errors, so the Collector keeps their traces', async () => {
    h = ReplayHarness.create()
    await h.start()
    await h.click()
    await h.throwError()
    await h.flush()
    await h.replayIds().should.eql(['span true replay-1', 'error replay-1'])
  })

  it('stops and drops the events when the user takes back replay consent', async () => {
    h = ReplayHarness.create()
    await h.start()
    await h.emit({ type: 2 })
    await h.revokeReplay()
    await h.flush()
    await h.chunks().should.eql([])
    await h.isStopped().should.be.true()
  })
})

describe('maskOptions (OBSERVE.md section 5), with rrweb', () => {
  it('masks all text and inputs, except the unmask list and data-benchdog-unmask', async () => {
    await MaskHarness.create()
      .snapshotTexts(
        [
          '<p>Joe Gaudet</p>',
          '<span data-test-price>$42.00</span>',
          '<div data-benchdog-unmask>Free shipping <b data-benchdog-mask>for Joe</b></div>',
          '<input value="joe@example.com">',
          '<input data-test-price value="12">',
          '<input type="password" data-benchdog-unmask value="secret">',
        ].join(''),
        ['[data-test-price]'],
      )
      .should.eql([
        '*** ******',
        '$42.00',
        'Free shipping',
        '*** ***',
        'value=***************',
        'value=12',
        'value=******',
      ])
  })
})
