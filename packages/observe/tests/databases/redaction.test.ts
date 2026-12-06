import '@harnessed-ts/should/register'

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { DETECTORS, redact } from '@benchdog-ts/core'
import type { Json, ObserveRules } from '@benchdog-ts/core'
import { afterAll, beforeAll, describe, it } from 'vitest'
import { stringify } from 'yaml'

import { collectorConfig, otlpJson } from '../../src/index.js'
import type { OtlpKeyValue, OtlpValue } from '../../src/index.js'

const image = process.env.BENCHDOG_TEST_COLLECTOR_IMAGE
if (!image) {
  throw new Error(
    'Set BENCHDOG_TEST_COLLECTOR_IMAGE (otel/opentelemetry-collector-contrib:0.165.0) to run these tests. They need Docker.',
  )
}

// The Collector hash needs a key of 32 bytes or more, so each case uses this salt. The expected
// result comes from the TypeScript core, which passes the vectors with their own salts.
const SALT = 'benchdog-collector-test-salt-0123456789'
const PORT = 14_390

interface Case {
  name: string
  rules: ObserveRules
  input: Record<string, unknown>
  output?: Record<string, Json>
}

const vectors = JSON.parse(
  readFileSync(new URL('../../../../spec/vectors/observe/redact.json', import.meta.url), 'utf8'),
) as { cases: Case[] }
const cases = vectors.cases
  .filter(c => c.output)
  .map(c => ({ ...c, rules: { ...c.rules, ...(c.rules.salt ? { salt: SALT } : {}) } }))

const toOtlp = (value: unknown): OtlpValue => {
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'boolean') return { boolValue: value }
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value }
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toOtlp) } }
  if (value && typeof value === 'object') {
    return {
      kvlistValue: { values: Object.entries(value).map(([key, v]) => ({ key, value: toOtlp(v) })) },
    }
  }
  return {}
}

/** Nested objects and arrays as flat keys, as the OTTL `flatten` editor gives them. */
const flatten = (value: Record<string, unknown>, prefix = ''): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(value).flatMap(([key, v]) => {
      const name = prefix + key
      if (Array.isArray(v)) return Object.entries(flatten({ ...v }, `${name}.`))
      if (v && typeof v === 'object')
        return Object.entries(flatten(v as Record<string, unknown>, `${name}.`))
      return [[name, v]]
    }),
  )

const LOOKAROUND = /\(\?<?[=!]/

/**
 * Does the Collector give the exact result of the SDK for this case? It does not when a value
 * pattern needs lookaround or the Luhn check (RE2 has neither), when a value rule drops (the
 * Collector masks), when a key hash sees a number (Go string, not canonical JSON), or when a mask
 * rule comes before a hash rule (the Collector hashes first).
 */
function exact(c: Case): boolean {
  const rules = c.rules.redact ?? []
  const patterns = rules.flatMap(r =>
    r.pattern !== undefined ? [r.pattern] : (r.detect ?? []).map(d => DETECTORS[d]),
  )
  if (patterns.some(p => LOOKAROUND.test(p)) || rules.some(r => r.detect?.includes('card')))
    return false
  if (rules.some(r => !r.keys && r.action === 'drop')) return false
  const hashed = rules.filter(r => r.keys && r.action === 'hash').flatMap(r => r.keys!)
  const flat = flatten(c.input)
  if (
    Object.entries(flat).some(
      ([k, v]) =>
        typeof v !== 'string' && hashed.some(h => k.toLowerCase().endsWith(h.toLowerCase())),
    )
  ) {
    return false
  }
  // A key mask or hash of a map or a list applies to each flat key under it.
  const keyed = rules.filter(r => r.keys && r.action !== 'drop').flatMap(r => r.keys!)
  const nested = (value: unknown): boolean =>
    value !== null &&
    typeof value === 'object' &&
    Object.entries(value).some(
      ([k, v]) =>
        (v !== null &&
          typeof v === 'object' &&
          keyed.some(h => k.toLowerCase().endsWith(h.toLowerCase()))) ||
        nested(v),
    )
  if (nested(c.input)) return false
  const firstMask = rules.findIndex(r => r.action === 'mask')
  return firstMask === -1 || !rules.slice(firstMask).some(r => r.action === 'hash')
}

/** The words of the input that the SDK removed. The Collector must not keep one of them. */
function removedWords(input: Record<string, unknown>, output: Record<string, unknown>): string[] {
  const words = (value: unknown) =>
    JSON.stringify(value)
      .split(/[\s"{}[\],:]+/)
      .filter(Boolean)
  const kept = new Set(words(output))
  return [...new Set(words(Object.values(input)))].filter(word => !kept.has(word))
}

/** One Collector with one pipeline for each case, as a harness. */
class CollectorRedactionHarness extends ComponentHarness {
  static create(): CollectorRedactionHarness {
    return new CollectorRedactionHarness({ driver: 'none' })
  }

  dir = ''
  container = ''

  async start(): Promise<void> {
    this.dir = mkdtempSync(join(tmpdir(), 'benchdog-collector-'))
    chmodSync(this.dir, 0o777)
    const processors: Record<string, unknown> = {}
    const exporters: Record<string, unknown> = {}
    const pipelines: Record<string, unknown> = {
      logs: { receivers: ['otlp'], processors: [], exporters: ['routing/cases'] },
    }
    const table = cases.map((c, i) => {
      const compiled = collectorConfig({
        clickhouse: { endpoint: 'tcp://unused:9000' },
        rules: c.rules,
      })
      const names = compiled.service.pipelines.logs!.processors.filter(n => n !== 'memory_limiter')
      for (const name of names) processors[`${name}_c${i}`] = compiled.processors[name]
      exporters[`file/c${i}`] = { path: `/out/c${i}.json` }
      pipelines[`logs/c${i}`] = {
        receivers: ['routing/cases'],
        processors: names.map(n => `${n}_c${i}`),
        exporters: [`file/c${i}`],
      }
      return {
        context: 'resource',
        condition: `attributes["case"] == "c${i}"`,
        pipelines: [`logs/c${i}`],
      }
    })
    const config = {
      receivers: { otlp: { protocols: { http: { endpoint: `127.0.0.1:${PORT}` } } } },
      connectors: { 'routing/cases': { table } },
      processors,
      exporters,
      service: { pipelines, telemetry: { metrics: { level: 'none' } } },
    }
    writeFileSync(join(this.dir, 'config.yaml'), stringify(config, { lineWidth: 0 }))
    this.container = execFileSync('docker', [
      'run',
      '-d',
      '--rm',
      '--network',
      'host',
      '--user',
      '0',
      '-v',
      `${this.dir}:/out`,
      image!,
      '--config=/out/config.yaml',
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

  /** Sends the input of each case, and waits for the output of each pipeline. */
  async sendAll(): Promise<void> {
    const body = {
      resourceLogs: cases.map((c, i) => ({
        resource: { attributes: [{ key: 'case', value: { stringValue: `c${i}` } }] },
        scopeLogs: [
          {
            logRecords: [
              {
                body: { stringValue: '' },
                attributes: Object.entries(c.input).map(([key, v]) => ({ key, value: toOtlp(v) })),
              },
            ],
          },
        ],
      })),
    }
    const response = await fetch(`http://127.0.0.1:${PORT}/v1/logs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`OTLP: ${response.status}`)
    for (let i = 0; i < 60; i++) {
      const written = readdirSync(this.dir).filter(
        f => /^c\d+\.json$/.test(f) && readFileSync(join(this.dir, f), 'utf8').includes('\n'),
      )
      if (written.length === cases.length) return
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    throw new Error('The Collector did not write each case')
  }

  /** The attributes that the Collector wrote for a case, as JSON. */
  async output(index: number): Promise<Record<string, unknown>> {
    const line = readFileSync(join(this.dir, `c${index}.json`), 'utf8').split('\n')[0]!
    const doc = JSON.parse(line) as {
      resourceLogs: { scopeLogs: { logRecords: { attributes?: OtlpKeyValue[] }[] }[] }[]
    }
    const attributes = doc.resourceLogs[0]!.scopeLogs[0]!.logRecords[0]!.attributes ?? []
    return Object.fromEntries(attributes.map(kv => [kv.key, otlpJson(kv.value)]))
  }

  /** The words that the SDK removed and the Collector kept. */
  async leaked(index: number, sdk: Record<string, unknown>): Promise<string[]> {
    const output = await this.output(index)
    const removed = removedWords(cases[index]!.input, sdk)
    const kept = new Set(JSON.stringify(Object.values(output)).split(/[\s"{}[\],:]+/))
    return removed.filter(word => kept.has(word))
  }
}
Harness({ host: testId('benchdog-collector-redaction') as Selector })(
  CollectorRedactionHarness as abstract new (
    env: EnvConfig,
    parentScope?: readonly Selector[],
  ) => unknown,
  undefined as never,
)

describe('spec/vectors/observe/redact.json, in the Collector', () => {
  const collector = CollectorRedactionHarness.create()
  beforeAll(async () => {
    await collector.start()
    await collector.sendAll()
  }, 120_000)
  afterAll(() => collector.stop())

  cases.forEach((c, i) => {
    if (exact(c)) {
      it(`${c.name}: the same result as the SDK`, async () => {
        const sdk = flatten(await redact(c.input, c.rules))
        await collector.output(i).should.eql(sdk)
      })
    } else {
      it(`${c.name}: no value that the SDK removes`, async () => {
        await collector.leaked(i, await redact(c.input, c.rules)).should.eql([])
      })
    }
  })
})
