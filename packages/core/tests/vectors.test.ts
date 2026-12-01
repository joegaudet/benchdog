import { readdirSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { bucket, canonicalJson, evaluate, hashAuditEntry, verifyAuditChain } from '../src/index.js'
import type { AuditEntry, Context, FlagSet, FlagType, GroupRegistry } from '../src/index.js'

const spec = new URL('../../../spec/', import.meta.url)
const json = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, spec), 'utf8')) as T

interface EvalCase {
  name: string
  flag: string
  context: Context & { now?: string; random?: number }
  default: unknown
  type?: FlagType
  expect: Record<string, unknown>
}

interface EvalFile {
  groups?: Record<string, string[]>
  flagSet: FlagSet
  cases: EvalCase[]
}

const registry = (groups: Record<string, string[]> = {}): GroupRegistry =>
  Object.fromEntries(
    Object.entries(groups).map(([name, ids]) => [
      name,
      (actor: { id: string }) => ids.includes(actor.id),
    ]),
  )

describe('spec/vectors/eval', () => {
  for (const file of readdirSync(new URL('vectors/eval/', spec))) {
    const doc = json<EvalFile>(`vectors/eval/${file}`)
    describe(file, () => {
      for (const c of doc.cases) {
        it(c.name, () => {
          const result = evaluate(doc.flagSet, c.flag, c.context, c.default, {
            expectedType: c.type,
            groups: registry(doc.groups),
          })
          expect(result).toEqual(c.expect)
        })
      }
    })
  }
})

describe('spec/vectors/bucket.json', () => {
  const doc = json<{ cases: { text: string; bucket: number }[] }>('vectors/bucket.json')
  it.each(doc.cases)('bucket($text) is $bucket', ({ text, bucket: expected }) => {
    expect(bucket(text)).toBe(expected)
  })
})

describe('spec/vectors/audit.json', () => {
  const doc = json<{
    entries: { name: string; entry: Omit<AuditEntry, 'hash'>; canonical: string; hash: string }[]
    chains: { name: string; entries: AuditEntry[]; expect: Record<string, unknown> }[]
  }>('vectors/audit.json')

  for (const e of doc.entries) {
    it(`${e.name}: canonical JSON`, () => {
      expect(canonicalJson(e.entry)).toBe(e.canonical)
    })
    it(`${e.name}: hash`, async () => {
      expect(await hashAuditEntry(e.entry)).toBe(e.hash)
    })
  }

  for (const c of doc.chains) {
    it(`chain: ${c.name}`, async () => {
      expect(await verifyAuditChain(c.entries)).toEqual(c.expect)
    })
  }
})
