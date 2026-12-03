import '@harnessed-ts/should/register'

import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { eventRecord } from '@benchdog-ts/core'
import type { EventsFile } from '@benchdog-ts/core'
import { afterAll, beforeAll, describe, it } from 'vitest'

import { stringify } from 'yaml'

import { ClickHouseObserveStore, collectorConfig } from '../../src/index.js'

const url = process.env.BENCHDOG_TEST_CLICKHOUSE_URL
const image = process.env.BENCHDOG_TEST_COLLECTOR_IMAGE
if (!url || !image) {
  throw new Error(
    'Set BENCHDOG_TEST_CLICKHOUSE_URL and BENCHDOG_TEST_COLLECTOR_IMAGE to run these tests.',
  )
}

const PORT = 14_392
const EVENTS: EventsFile = {
  events: {
    'checkout.completed': {
      properties: {
        order_id: { type: 'string' },
        total: { type: 'number' },
        plan: { enum: ['free', 'pro'] },
      },
      required: ['order_id', 'total'],
    },
  },
}

/** A Collector with the event checks of an events file, as a harness. */
class EventChecksHarness extends ComponentHarness {
  static create(): EventChecksHarness {
    return new EventChecksHarness({ driver: 'none' })
  }

  container = ''
  environment = `ev${Date.now().toString(36)}`
  store = new ClickHouseObserveStore({ url: url!, database: 'benchdog' })

  async start(): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), 'benchdog-events-'))
    chmodSync(dir, 0o777)
    const credentials = new URL(url!)
    const config = collectorConfig({
      clickhouse: {
        endpoint: `tcp://${credentials.hostname}:9000`,
        database: 'benchdog',
        username: decodeURIComponent(credentials.username),
        password: decodeURIComponent(credentials.password),
      },
      events: EVENTS,
      otlp: { grpc: '127.0.0.1:14393', http: `127.0.0.1:${PORT}` },
    })
    // No metrics port: other Collectors of the tests use the host network too.
    const yaml = stringify({
      ...config,
      service: { ...config.service, telemetry: { metrics: { level: 'none' } } },
    })
    writeFileSync(join(dir, 'config.yaml'), yaml.replace(/flush_timeout: 5s/g, 'flush_timeout: 1s'))
    this.container = execFileSync('docker', [
      'run',
      '-d',
      '--rm',
      '--network',
      'host',
      '-v',
      `${dir}:/etc/bd`,
      image!,
      '--config=/etc/bd/config.yaml',
    ])
      .toString()
      .trim()
    for (let i = 0; i < 60; i++) {
      const up = await fetch(`http://127.0.0.1:${PORT}/v1/logs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"resourceLogs":[]}',
      }).then(
        r => r.ok,
        () => false,
      )
      if (up) return
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    throw new Error(
      `The Collector did not start: ${execFileSync('docker', ['logs', this.container]).toString()}`,
    )
  }

  async stop(): Promise<void> {
    if (this.container) execFileSync('docker', ['rm', '-f', this.container])
  }

  async send(events: [string, Record<string, unknown>][]): Promise<void> {
    const time = new Date().toISOString()
    const logRecords = events.map(([name, properties]) =>
      eventRecord({ name, properties, time, actor: 'user:1', anonymousId: null, session: null }),
    )
    const response = await fetch(`http://127.0.0.1:${PORT}/v1/logs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        resourceLogs: [
          {
            resource: {
              attributes: [
                { key: 'deployment.environment.name', value: { stringValue: this.environment } },
              ],
            },
            scopeLogs: [{ logRecords }],
          },
        ],
      }),
    })
    if (!response.ok) throw new Error(`OTLP: ${response.status}`)
  }

  private range() {
    const day = Math.floor(Date.now() / 86_400_000) * 86_400_000
    return {
      from: new Date(day - 86_400_000).toISOString(),
      to: new Date(day + 2 * 86_400_000).toISOString(),
    }
  }

  /** Waits until ClickHouse has this many events and rejects. */
  async settle(events: number, rejects: number): Promise<void> {
    for (let i = 0; i < 120; i++) {
      const [e, r] = await Promise.all([
        this.store.eventCounts(this.environment, { ...this.range(), interval: 'day' }),
        this.store.rejectCounts(this.environment, this.range()),
      ])
      if (
        e.reduce((n, c) => n + c.count, 0) === events &&
        r.reduce((n, c) => n + c.count, 0) === rejects
      )
        return
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    throw new Error('ClickHouse did not get the events')
  }

  async rejects(): Promise<string[]> {
    return (await this.store.rejectCounts(this.environment, this.range())).map(
      c => `${c.name} ${c.reason} ${c.count}`,
    )
  }

  async events(): Promise<string[]> {
    return (
      await this.store.eventCounts(this.environment, { ...this.range(), interval: 'day' })
    ).map(c => `${c.name} ${c.count}`)
  }
}
Harness({ host: testId('benchdog-event-checks') as Selector })(
  EventChecksHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

describe('the event checks, in the Collector', () => {
  const collector = EventChecksHarness.create()
  beforeAll(async () => {
    await collector.start()
    await collector.send([
      ['checkout.completed', { order_id: 'o-1', total: 10.5, plan: 'pro' }],
      ['checkout.completed', { order_id: 'o-2', total: 3 }],
      ['checkout.completed', { total: 1 }],
      ['checkout.completed', { order_id: 'o-3', total: 'ten' }],
      ['checkout.completed', { order_id: 'o-4', total: 1, plan: 'team' }],
      ['checkout.started', {}],
    ])
    await collector.settle(2, 4)
  }, 120_000)
  afterAll(() => collector.stop())

  it('writes the valid events to the events table', async () => {
    await collector.events().should.eql(['checkout.completed 2'])
  })

  it('writes each rejected event with its reason to the rejects table', async () => {
    await collector
      .rejects()
      .should.eql([
        'checkout.completed ENUM /plan 1',
        'checkout.completed REQUIRED /order_id 1',
        'checkout.completed TYPE /total 1',
        'checkout.started UNKNOWN_EVENT  1',
      ])
  })
})
