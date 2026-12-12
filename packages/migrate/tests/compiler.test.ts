import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { PLAN_SCHEMA } from '../src/compiler/plan-schema.js'
import {
  checkPlan,
  compilePlan,
  initFiles,
  parsePlanText,
  planHash,
} from '../src/compiler/index.js'
import type { Manifest } from '../src/compiler/index.js'

const NOW = new Date('2026-12-12T07:00:00Z')
const spec = fileURLToPath(new URL('../../../spec/', import.meta.url))
const compileDir = join(spec, 'vectors/migrate/compile')

const filesUnder = (dir: string, prefix = ''): string[] =>
  readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    return statSync(path).isDirectory()
      ? filesUnder(path, `${prefix}${name}/`)
      : [`${prefix}${name}`]
  })

// A plan as a loose object, for a test that breaks one field.
interface Loose {
  adapter: { migrator: string }
  transform: { forward: { columns: Record<string, string> } }
  verify: { invariants: string[]; shadowReads?: { ramp: number[] } }
}

const planText = (name: string): string => readFileSync(join(compileDir, name, 'plan.yaml'), 'utf8')

describe('the plan schema of the compiler', () => {
  it('is a copy of spec/schema/migrate/plan.schema.json', () => {
    const file = JSON.parse(readFileSync(join(spec, 'schema/migrate/plan.schema.json'), 'utf8'))
    expect(PLAN_SCHEMA).toEqual(file)
  })
})

describe('spec/vectors/migrate/compile', () => {
  const cases = readdirSync(compileDir).filter(name => name !== 'init')

  for (const name of cases) {
    it(`${name}: the compiler writes the expected files`, () => {
      const result = compilePlan(planText(name), { now: NOW, contract: true })
      if (!result.ok) throw new Error(JSON.stringify(result.problems))
      const expected = filesUnder(join(compileDir, name, 'expected')).sort()
      expect(result.files.map(file => file.path).sort()).toEqual(expected)
      for (const file of result.files) {
        const want = readFileSync(join(compileDir, name, 'expected', file.path), 'utf8')
        expect(file.content, file.path).toBe(want)
      }
    })
  }

  it('init writes the ledger migration', () => {
    const files = initFiles({ migrator: 'rails', now: NOW })
    expect(files).toHaveLength(1)
    const want = readFileSync(join(compileDir, 'init/rails', files[0]!.path), 'utf8')
    expect(files[0]!.content).toBe(want)
  })
})

describe('compilePlan', () => {
  const text = planText('split_customer_name')
  const compiled = (): { manifest: Manifest; paths: string[] } => {
    const result = compilePlan(text, { now: NOW })
    if (!result.ok) throw new Error(JSON.stringify(result.problems))
    return { manifest: result.manifest, paths: result.files.map(file => file.path) }
  }

  it('does not write the contract migration with no contract option', () => {
    const { manifest, paths } = compiled()
    expect(manifest.migrations.contract).toBeNull()
    expect(paths.some(path => path.endsWith('_contract.rb'))).toBe(false)
  })

  it('keeps the version of a migration from the last compile', () => {
    const { manifest } = compiled()
    const later = compilePlan(text, { now: new Date('2027-01-01T00:00:00Z'), previous: manifest })
    if (!later.ok) throw new Error('compile failed')
    expect(later.manifest.migrations.expand).toEqual(manifest.migrations.expand)
    expect(later.warnings).toEqual([])
  })

  it('gives a warning when the plan changed after the last compile', () => {
    const { manifest } = compiled()
    const changed = text.replace('team-billing', 'team-growth')
    const later = compilePlan(changed, { now: NOW, previous: manifest })
    if (!later.ok) throw new Error('compile failed')
    expect(later.warnings).toHaveLength(1)
    expect(later.manifest.planHash).not.toBe(manifest.planHash)
  })

  it('takes the model from the option', () => {
    const result = compilePlan(text, { now: NOW, model: 'Billing::Customer' })
    if (!result.ok) throw new Error('compile failed')
    expect(result.manifest.host.model).toBe('Billing::Customer')
  })

  it('has a statement for each direction that uses expressions, and none for a hook', () => {
    const { manifest } = compiled()
    expect(manifest.forwardHook).toBe('Customers::SplitName')
    expect(manifest.statements.syncForward).toBeUndefined()
    expect(manifest.statements.syncReverse).toBeDefined()
  })

  it('gives the problems of a plan that the schema refuses', () => {
    const result = compilePlan({ id: 'x' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.problems.every(problem => problem.code === 'schema')).toBe(true)
  })

  it('gives the codes of the plan rules and of the expressions', () => {
    const plan = parsePlanText(planText('normalize_email')) as Loose
    plan.transform.forward.columns.email_normalized = 'pg_sleep(1)'
    plan.verify.invariants = ['email_normalized =']
    plan.verify.shadowReads = { ramp: [50, 10] }
    const result = checkPlan(plan)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.problems.map(problem => problem.code)).toEqual([
        'ramp_order',
        'expr_function',
        'expr_syntax',
      ])
    }
  })

  it('refuses an expression that reads a column of the other side', () => {
    const plan = parsePlanText(planText('normalize_email')) as Loose
    plan.transform.forward.columns.email_normalized = 'lower(email_normalized)'
    const result = compilePlan(plan, { now: NOW })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.problems[0]!.code).toBe('expr_column')
  })

  it('refuses a migrator and a shape that it does not write yet', () => {
    const plan = parsePlanText(planText('normalize_email')) as Loose
    plan.adapter.migrator = 'django'
    const result = compilePlan(plan, { now: NOW })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.problems[0]!.code).toBe('unsupported')
  })

  it('gives the same hash for the same plan with another key order', () => {
    const plan = parsePlanText(text) as Record<string, unknown>
    const reversed = Object.fromEntries(Object.entries(plan).reverse())
    expect(planHash(reversed as never)).toBe(planHash(plan as never))
    expect(planHash(plan as never)).toMatch(/^[0-9a-f]{64}$/)
  })
})
