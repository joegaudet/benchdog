import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { describe, it } from 'vitest'

import type { Host } from './index.js'

const ns = (iso: string, ms = 0) => `${BigInt(Date.parse(iso) + ms) * 1_000_000n}`

const resource = (environment: string) => ({
  attributes: [
    { key: 'service.name', value: { stringValue: 'shop' } },
    { key: 'deployment.environment.name', value: { stringValue: environment } },
  ],
})

/**
 * The OTLP data that a host MUST put in its Observe store for {@link observeApiContract}. The
 * environments are those of the admin API contract fixture.
 */
export const OBSERVE_FIXTURE = {
  logs: {
    resourceLogs: [
      {
        resource: resource('production'),
        scopeLogs: [
          {
            logRecords: [
              { timeUnixNano: ns('2026-12-03T10:00:00Z'), eventName: 'checkout.completed' },
              { timeUnixNano: ns('2026-12-03T10:30:00Z'), eventName: 'checkout.completed' },
              { timeUnixNano: ns('2026-12-03T11:15:00Z'), eventName: 'cart.viewed' },
              {
                timeUnixNano: ns('2026-12-03T10:00:01Z'),
                severityText: 'ERROR',
                severityNumber: 17,
                body: { stringValue: 'Payment failed' },
                traceId: '0af7651916cd43dd8448eb211c80319c',
                spanId: 'b7ad6b7169203331',
              },
              {
                timeUnixNano: ns('2026-12-03T10:00:02Z'),
                severityText: 'INFO',
                severityNumber: 9,
                body: { stringValue: 'Cart saved' },
              },
            ],
          },
        ],
      },
    ],
  },
  traces: {
    resourceSpans: [
      {
        resource: resource('production'),
        scopeSpans: [
          {
            spans: [
              {
                traceId: '0af7651916cd43dd8448eb211c80319c',
                spanId: 'b7ad6b7169203331',
                name: 'POST /checkout',
                kind: 2,
                startTimeUnixNano: ns('2026-12-03T10:00:01Z'),
                endTimeUnixNano: ns('2026-12-03T10:00:01Z', 250),
                status: { code: 2, message: 'boom' },
              },
            ],
          },
        ],
      },
    ],
  },
}

type User = 'alice' | 'eve' | 'val' | 'amy' | null

/** The Observe query routes of a host, over HTTP, as a harness. */
export class ObserveApiHarness extends ComponentHarness {
  static create(host: Host, user: User): ObserveApiHarness {
    const harness = new ObserveApiHarness({ driver: 'none' })
    harness.host = host
    harness.user = user
    return harness
  }

  host!: Host
  user: User = null

  private async get(path: string): Promise<{ status: number; body: Record<string, unknown> }> {
    const response = await fetch(`${this.host.baseUrl}${path}`, {
      headers: this.user ? { authorization: `Bearer ${this.user}` } : {},
    })
    return { status: response.status, body: (await response.json()) as Record<string, unknown> }
  }

  /** `<status>` and, for a problem, its code: `200`, `404 NOT_FOUND`. */
  async status(path: string): Promise<string> {
    const { status, body } = await this.get(path)
    return status < 300 ? String(status) : `${status} ${String(body.code)}`
  }

  async body(path: string): Promise<Record<string, unknown>> {
    return (await this.get(path)).body
  }

  /** The `observe` field of `GET /capabilities`. */
  async observeCapability(): Promise<unknown> {
    return (await this.get('/capabilities')).body.observe
  }

  /** Each span of a trace as `<name> <status> <duration ns>`. */
  async spans(path: string): Promise<string[]> {
    const spans = (await this.get(path)).body.spans as {
      name: string
      statusCode: string
      durationNs: number
    }[]
    return spans.map(s => `${s.name} ${s.statusCode} ${s.durationNs}`)
  }

  /** Each log record as `<severity> <body>`. */
  async logs(path: string): Promise<string[]> {
    const logs = (await this.get(path)).body.logs as { severityText: string; body: string }[]
    return logs.map(l => `${l.severityText} ${l.body}`)
  }
}
Harness({ host: testId('benchdog-observe-api') as Selector })(
  ObserveApiHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

const RANGE = 'from=2026-12-03T00:00:00Z&to=2026-12-04T00:00:00Z'
const TRACE = '0af7651916cd43dd8448eb211c80319c'

/**
 * The contract of the Observe query routes. `makeHost(true)` gives a host with the admin API
 * contract fixture and an Observe store that has {@link OBSERVE_FIXTURE}. `makeHost(false)`
 * gives a host with no Observe store.
 */
export function observeApiContract(
  name: string,
  makeHost: (observe: boolean) => Promise<Host>,
): void {
  const withHost =
    (observe: boolean, test: (host: Host) => Promise<void>) => async (): Promise<void> => {
      const host = await makeHost(observe)
      try {
        await test(host)
      } finally {
        await host.close()
      }
    }
  const as = (host: Host, user: User) => ObserveApiHarness.create(host, user)

  describe(`${name}: Observe query API contract`, () => {
    it(
      'says in GET /capabilities if Observe is on',
      withHost(true, async host => {
        await as(host, 'val').observeCapability().should.equal(true)
      }),
    )

    it(
      'gives 404 for each query route, and observe false, with no Observe store',
      withHost(false, async host => {
        await as(host, 'val').observeCapability().should.equal(false)
        await as(host, 'val')
          .status(`/observe/events?environment=production&${RANGE}&interval=hour`)
          .should.equal('404 NOT_FOUND')
        await as(host, 'val')
          .status(`/observe/traces/${TRACE}?environment=production`)
          .should.equal('404 NOT_FOUND')
        await as(host, 'val')
          .status(`/observe/logs?environment=production&${RANGE}`)
          .should.equal('404 NOT_FOUND')
      }),
    )

    it(
      'counts the events for each hour',
      withHost(true, async host => {
        await as(host, 'val')
          .body(`/observe/events?environment=production&${RANGE}&interval=hour`)
          .should.eql({
            counts: [
              { name: 'checkout.completed', bucket: '2026-12-03T10:00:00.000Z', count: 2 },
              { name: 'cart.viewed', bucket: '2026-12-03T11:00:00.000Z', count: 1 },
            ],
          })
      }),
    )

    it(
      'counts one event name for each day',
      withHost(true, async host => {
        await as(host, 'val')
          .body(
            `/observe/events?environment=production&${RANGE}&interval=day&name=checkout.completed`,
          )
          .should.eql({
            counts: [{ name: 'checkout.completed', bucket: '2026-12-03T00:00:00.000Z', count: 2 }],
          })
      }),
    )

    it(
      'gives the spans of a trace, and 404 for an unknown trace',
      withHost(true, async host => {
        await as(host, 'val')
          .spans(`/observe/traces/${TRACE}?environment=production`)
          .should.eql(['POST /checkout Error 250000000'])
        await as(host, 'val')
          .status(`/observe/traces/${'f'.repeat(32)}?environment=production`)
          .should.equal('404 NOT_FOUND')
      }),
    )

    it(
      'gives the log records, newest first, and finds them by text and by trace',
      withHost(true, async host => {
        const api = as(host, 'val')
        await api
          .logs(`/observe/logs?environment=production&${RANGE}`)
          .should.eql(['INFO Cart saved', 'ERROR Payment failed'])
        await api
          .logs(`/observe/logs?environment=production&${RANGE}&q=payment`)
          .should.eql(['ERROR Payment failed'])
        await api
          .logs(`/observe/logs?environment=production&${RANGE}&traceId=${TRACE}`)
          .should.eql(['ERROR Payment failed'])
        await api
          .logs(`/observe/logs?environment=production&${RANGE}&limit=1`)
          .should.eql(['INFO Cart saved'])
      }),
    )

    it(
      'keeps the environments apart',
      withHost(true, async host => {
        await as(host, 'val')
          .body(`/observe/events?environment=development&${RANGE}&interval=day`)
          .should.eql({ counts: [] })
      }),
    )

    it(
      'needs a sign-in, and the viewer role in the environment',
      withHost(true, async host => {
        const path = `/observe/events?environment=production&${RANGE}&interval=day`
        await as(host, null).status(path).should.equal('401 UNAUTHENTICATED')
        await as(host, 'amy').status(path).should.equal('403 FORBIDDEN')
        await as(host, 'amy')
          .status(`/observe/traces/${TRACE}?environment=production`)
          .should.equal('403 FORBIDDEN')
        await as(host, 'amy')
          .status(`/observe/logs?environment=production&${RANGE}`)
          .should.equal('403 FORBIDDEN')
      }),
    )

    it(
      'refuses a query that is not valid',
      withHost(true, async host => {
        const api = as(host, 'val')
        await api
          .status(`/observe/events?environment=staging&${RANGE}`)
          .should.equal('404 NOT_FOUND')
        await api.status(`/observe/events?${RANGE}&interval=day`).should.equal('422 INVALID')
        await api
          .status('/observe/events?environment=production&from=2026-12-03T00:00:00Z&interval=day')
          .should.equal('422 INVALID')
        await api
          .status(
            '/observe/events?environment=production&from=yesterday&to=2026-12-03T00:00:00Z&interval=day',
          )
          .should.equal('422 INVALID')
        await api
          .status(
            '/observe/events?environment=production&from=2026-12-04T00:00:00Z&to=2026-12-03T00:00:00Z&interval=day',
          )
          .should.equal('422 INVALID')
        await api
          .status(`/observe/events?environment=production&${RANGE}&interval=minute`)
          .should.equal('422 INVALID')
        await api
          .status(`/observe/logs?environment=production&${RANGE}&limit=501`)
          .should.equal('422 INVALID')
        await api
          .status('/observe/traces/not-a-trace?environment=production')
          .should.equal('422 INVALID')
      }),
    )
  })
}
