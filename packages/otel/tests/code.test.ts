import '@harnessed-ts/should/register'

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { fingerprint } from '@benchdog-ts/core'
import type { CodeFrame } from '@benchdog-ts/core'
import { SpanKind } from '@opentelemetry/api'
import { InMemoryLogRecordExporter } from '@opentelemetry/sdk-logs'
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base'
import { pino } from 'pino'
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest'

import { benchdogPinoMixin, runJob, startBenchdogOtel } from '../src/index.js'
import type { BenchdogOtel, BenchdogOtelOptions } from '../src/index.js'
import {
  chargeCard,
  chargeJob,
  charge,
  checkout,
  logLines,
  sendReceipt,
  tracedCharge,
} from './fixtures/shop.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const SHOP = 'tests/fixtures/shop.ts'
const SHOP_LINES = readFileSync(new URL('fixtures/shop.ts', import.meta.url), 'utf8').split('\n')

/** The line (from 1) with the comment `line: <tag>`, or after the comment `next line: <tag>`. */
const lineOf = (tag: string) => {
  const at = SHOP_LINES.findIndex(l => l.includes(`// line: ${tag}`))
  return at >= 0 ? at + 1 : SHOP_LINES.findIndex(l => l.includes(`// next line: ${tag}`)) + 2
}
/** The column (from 1) of `token` on the line of `tag`. */
const columnOf = (tag: string, token: string) => SHOP_LINES[lineOf(tag) - 1]!.indexOf(token) + 1

/** The code attributes of a fixture line. */
const origin = (fn: string, tag: string, token: string) => ({
  'code.function.name': fn,
  'code.file.path': SHOP,
  'code.line.number': lineOf(tag),
  'code.column.number': columnOf(tag, token),
})

const CODE_KEYS = ['code.function.name', 'code.file.path', 'code.line.number', 'code.column.number']
const codeOf = (attributes: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(attributes).filter(([k]) => CODE_KEYS.includes(k)))

/** The Node layer with exporters in memory, and the shop app of the fixture. */
class CodeHarness extends ComponentHarness {
  static create(): CodeHarness {
    return new CodeHarness({ driver: 'none' })
  }

  spans = new InMemorySpanExporter()
  logs = new InMemoryLogRecordExporter()
  otel!: BenchdogOtel
  lines: Record<string, unknown>[] = []

  async start(options: Partial<BenchdogOtelOptions> = {}): Promise<void> {
    this.otel = startBenchdogOtel({
      service: 'shop-api',
      environment: 'production',
      release: '1.2',
      projectRoot: ROOT,
      rules: { redact: [{ id: 'keys', detect: ['api_key'], action: 'mask' }] },
      spanExporter: this.spans,
      logExporter: this.logs,
      batch: false,
      ...options,
    })
  }

  async stop(): Promise<void> {
    await this.otel.shutdown()
  }

  /** New exporters: the shutdown stops the old ones. */
  async reset(): Promise<void> {
    this.spans = new InMemorySpanExporter()
    this.logs = new InMemoryLogRecordExporter()
    this.lines = []
  }

  /** The app runs a traced call, a job and a request. */
  async run(): Promise<void> {
    await charge()
    await sendReceipt({})
    checkout(this.otel.tracer)
    await this.otel.flush()
  }

  /** The code attributes of each span, by span name. */
  async spanCode(): Promise<Record<string, Record<string, unknown>>> {
    return Object.fromEntries(
      this.spans
        .getFinishedSpans()
        .map(s => [`${s.name} ${SpanKind[s.kind]}`, codeOf(s.attributes)]),
    )
  }

  /** The resource attributes of the release code. */
  async releaseCode(): Promise<Record<string, unknown>> {
    const a = this.spans.getFinishedSpans()[0]?.resource.attributes ?? {}
    return Object.fromEntries(Object.entries(a).filter(([k]) => k.startsWith('vcs.')))
  }

  /** A pino logger with the Benchdog mixin writes an info and a warn line in a traced call. */
  async logLines(): Promise<Record<string, unknown>[]> {
    const log = pino(
      { mixin: benchdogPinoMixin() },
      {
        write: (line: string) => void this.lines.push(JSON.parse(line) as Record<string, unknown>),
      },
    )
    logLines(log)
    return this.lines.map(l => ({ msg: l['msg'], ...codeOf(l) }))
  }

  /** Runs `fn`, which fails, and gives the error records of the logs. */
  async failure(fn: () => Promise<unknown>): Promise<Record<string, unknown>[]> {
    await fn().catch(() => undefined)
    await this.otel.flush()
    return this.logs
      .getFinishedLogRecords()
      .filter(r => r.attributes['benchdog.fingerprint'] !== undefined)
      .map(r => ({ ...r.attributes, severityText: r.severityText }))
  }

  /** The count of error records of `fn`. */
  async issueCount(fn: () => Promise<unknown>): Promise<number> {
    return (await this.failure(fn)).length
  }

  /** The first frame of the error record of `fn`, and the checks of the record. */
  async issue(fn: () => Promise<unknown>) {
    const [record] = await this.failure(fn)
    const frames = JSON.parse(String(record?.['benchdog.frames'])) as CodeFrame[]
    const issueFrames = frames.map(({ context: _context, column, ...f }) => ({
      ...f,
      ...(column ? { column } : {}),
    }))
    const span = this.spans.getFinishedSpans().find(s => s.events.length > 0)
    return {
      type: record?.['exception.type'],
      message: record?.['exception.message'],
      severity: record?.severityText,
      first: frames[0],
      stack: String(record?.['exception.stacktrace']).split('\n')[0],
      fingerprint:
        record?.['benchdog.fingerprint'] ===
        (await fingerprint({
          type: String(record?.['exception.type']),
          message: String(record?.['exception.message']),
          frames: issueFrames,
        })),
      sameTrace:
        this.logs.getFinishedLogRecords()[0]?.spanContext?.spanId === span?.spanContext().spanId,
    }
  }
}
Harness({ host: testId('benchdog-otel-code') as Selector })(
  CodeHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

describe('code origin on spans (FR-12)', () => {
  const app = CodeHarness.create()
  beforeAll(async () => {
    await app.start()
    await app.run()
  })
  afterAll(() => app.stop())

  it('gives traced(), job and entry spans the first in-app frame, and no other span', async () => {
    await app.spanCode().should.eql({
      'PaymentService.charge INTERNAL': origin('charge', 'traced', 'traced('),
      'process send-receipt CONSUMER': origin('sendReceipt', 'runJob', 'runJob('),
      'GET /inner SERVER': {},
      'SELECT orders CLIENT': {},
      'POST /checkout SERVER': origin('handleCheckout', 'server', 'startActiveSpan'),
    })
  })
})

describe('codeOrigin: false', () => {
  const app = CodeHarness.create()
  beforeAll(async () => {
    await app.start({ codeOrigin: false })
    await app.run()
  })
  afterAll(() => app.stop())

  it('puts no code attribute on any span', async () => {
    await app.spanCode().should.eql({
      'PaymentService.charge INTERNAL': {},
      'process send-receipt CONSUMER': {},
      'GET /inner SERVER': {},
      'SELECT orders CLIENT': {},
      'POST /checkout SERVER': {},
    })
  })
})

describe('release code on the resource (FR-11)', () => {
  const saved = { ...process.env }
  const app = CodeHarness.create()
  afterEach(async () => {
    await app.stop()
    await app.reset()
    process.env = { ...saved }
  })

  it('reads the repository and the commit from the environment', async () => {
    process.env['GITHUB_SHA'] = '3F9A2C1D8E7B6A5948372615049F8E7D6C5B4A39'
    process.env['BENCHDOG_REPOSITORY_URL'] = 'git@github.com:alder/shop.git'
    await app.start()
    await app.run()
    await app.releaseCode().should.eql({
      'vcs.repository.url.full': 'https://github.com/alder/shop',
      'vcs.ref.head.revision': '3f9a2c1d8e7b6a5948372615049f8e7d6c5b4a39',
    })
  })

  it('takes the options first, and leaves out what it does not know', async () => {
    process.env['GITHUB_SHA'] = '3f9a2c1'
    delete process.env['BENCHDOG_REPOSITORY_URL']
    delete process.env['GITHUB_REPOSITORY']
    delete process.env['CI_PROJECT_URL']
    await app.start({ commit: 'abcdef0' })
    await app.run()
    await app.releaseCode().should.eql({ 'vcs.ref.head.revision': 'abcdef0' })
  })
})

describe('the log caller (FR-13)', () => {
  const app = CodeHarness.create()
  afterEach(async () => {
    await app.stop()
    await app.reset()
  })
  const info = { msg: 'Cart opened' }
  const warn = { msg: 'Card declined' }

  it('gives only warn and above the code attributes by default', async () => {
    await app.start()
    await app.logLines().should.eql([info, { ...warn, ...origin('logLines', 'warn', 'warn(') }])
  })

  it("gives each level the code attributes with logCodeOrigin: 'all'", async () => {
    await app.start({ logCodeOrigin: 'all' })
    await app.logLines().should.eql([
      { ...info, ...origin('logLines', 'info', 'info(') },
      { ...warn, ...origin('logLines', 'warn', 'warn(') },
    ])
  })

  it('gives no code attributes with logCodeOrigin: false', async () => {
    await app.start({ logCodeOrigin: false })
    await app.logLines().should.eql([info, warn])
  })
})

describe('backend exceptions become issues (FR-14)', () => {
  const app = CodeHarness.create()
  afterEach(async () => {
    await app.stop()
    await app.reset()
  })
  const hit = lineOf('throw')
  const thrown = {
    function: 'chargeCard',
    file: SHOP,
    line: hit,
    column: columnOf('throw', 'new PaymentDeclined'),
    inApp: true,
  }
  const context = {
    start: hit - 3,
    hit,
    lines: [
      '/** Throws: the context lines have a live API key. */',
      'export function chargeCard(): never {',
      "  const apiKey = '[REDACTED]'",
      '  throw new PaymentDeclined(`card_declined after ${apiKey.length} tries`) // line: throw',
      '}',
    ],
  }
  const issue = (first: CodeFrame) => ({
    type: 'PaymentDeclined',
    message: 'card_declined after 28 tries',
    severity: 'ERROR',
    first,
    stack: 'PaymentDeclined: card_declined after 28 tries',
    fingerprint: true,
    sameTrace: true,
  })

  it('writes an error record for a failed job, with frames and redacted context lines', async () => {
    await app.start()
    await app.issue(() => chargeJob({})).should.eql(issue({ ...thrown, context }))
  })

  it('writes an error record for a failed traced() call', async () => {
    await app.start()
    await app.issue(() => tracedCharge()).should.eql(issue({ ...thrown, context }))
  })

  it('writes one record when a job and a traced() call record the same error', async () => {
    await app.start()
    await app.issueCount(() => runJob('charge-card', {}, () => tracedCharge())).should.equal(1)
  })

  it('sends no context lines with contextLines: false', async () => {
    await app.start({ contextLines: false })
    await app.issue(() => chargeJob({})).should.eql(issue(thrown))
  })

  it('writes no record for an error outside a span', async () => {
    await app.start()
    await app.issueCount(async () => chargeCard()).should.equal(0)
  })
})
