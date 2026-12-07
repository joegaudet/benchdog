import { module, test } from 'qunit'
import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'

import { durationToken, parseTraceSearch, withTraceField } from 'benchdog-dashboard/observe'

/** The search field of the traces list, as a harness: the query of a text as `key=value`. */
class TraceSearchHarness extends ComponentHarness {
  static create(): TraceSearchHarness {
    return new TraceSearchHarness({ driver: 'none' })
  }

  async parse(q: string): Promise<string[]> {
    const { query, errors } = parseTraceSearch(q)
    return [
      ...Object.entries(query).map(([k, v]) => `${k}=${String(v)}`),
      ...errors.map(e => `error: ${e}`),
    ]
  }

  async set(q: string, key: string, value: string | null): Promise<string> {
    return withTraceField(q, key, value)
  }

  async duration(ms: number): Promise<string> {
    return durationToken(ms)
  }
}

const host: Selector = testId('trace-search')
Harness({ host })(
  TraceSearchHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

// Phase 31d, WI-14: the one search field of the traces list (FR-10 of the code links PRD).
module('Unit | trace search', function () {
  test('reads the fields and the text (FR-10)', async function () {
    await TraceSearchHarness.create()
      .parse('service:shop-api status:error release:1.2 name:orders checkout')
      .should.eql(['service=shop-api', 'errors=true', 'release=1.2', 'name=orders checkout'])
  })

  test('reads a duration: more than, less than, and a range (FR-10)', async function () {
    const h = TraceSearchHarness.create()
    await h.parse('duration:>500ms').should.eql(['minDurationMs=500'])
    await h.parse('duration:<2s').should.eql(['maxDurationMs=2000'])
    await h.parse('duration:1s..2.5s').should.eql(['minDurationMs=1000', 'maxDurationMs=2500'])
  })

  test('gives an error for a field it does not know and a bad duration (FR-10)', async function () {
    const h = TraceSearchHarness.create()
    await h
      .parse('duration:fast')
      .should.eql(['error: Type a duration such as duration:>500ms or duration:1s..2.5s.'])
    await h.parse('status:ok').should.eql(['error: The status can only be status:error.'])
  })

  test('sets, changes and removes one field and keeps the rest (FR-10)', async function () {
    const h = TraceSearchHarness.create()
    await h.set('checkout', 'status', 'error').should.equal('checkout status:error')
    await h.set('status:error checkout', 'status', null).should.equal('checkout')
    await h
      .set('duration:>1s service:shop-api', 'duration', '1s..2.5s')
      .should.equal('service:shop-api duration:1s..2.5s')
  })

  test('writes a duration in ms or s', async function () {
    const h = TraceSearchHarness.create()
    await h.duration(380).should.equal('380ms')
    await h.duration(1000).should.equal('1s')
    await h.duration(2450).should.equal('2.45s')
  })
})
