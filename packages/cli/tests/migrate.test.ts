import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { migrateCompile, migrateInit } from '../src/index.js'

const NOW = new Date('2026-12-12T07:00:00Z')
const plan = fileURLToPath(
  new URL('../../../spec/vectors/migrate/compile/split_customer_name/plan.yaml', import.meta.url),
)

const app = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'benchdog-migrate-'))
  writeFileSync(join(dir, 'Gemfile.lock'), 'GEM\n  specs:\n    railties (8.0.2)\n')
  return dir
}

describe('benchdog migrate init', () => {
  it('writes the ledger migration with the Rails version of the app', async () => {
    const dir = app()
    const result = await migrateInit({ dir, migrator: 'rails', now: NOW })
    expect(result).toEqual({
      code: 0,
      output: 'wrote db/migrate/20261212070000_create_benchdog_migrate_ledger.rb\n',
    })
    const file = readFileSync(
      join(dir, 'db/migrate/20261212070000_create_benchdog_migrate_ledger.rb'),
      'utf8',
    )
    expect(file).toContain('ActiveRecord::Migration[8.0]')
    expect(file).toContain('create_table :benchdog_migrations, id: :string')
  })

  it('does not write a second ledger migration', async () => {
    const dir = app()
    await migrateInit({ dir, migrator: 'rails', now: NOW })
    const again = await migrateInit({ dir, migrator: 'rails', now: new Date('2027-01-01') })
    expect(again.output).toContain('The ledger migration is there')
    expect(readdirSync(join(dir, 'db/migrate'))).toHaveLength(1)
  })

  it('refuses a migrator that is not available', async () => {
    expect((await migrateInit({ dir: app(), migrator: 'flyway' })).code).toBe(1)
  })
})

describe('benchdog migrate compile', () => {
  it('writes the expand migration, the manifest and the checklist', async () => {
    const dir = app()
    const result = await migrateCompile({ dir, plan, now: NOW })
    expect(result.code).toBe(0)
    expect(result.output).toContain(
      'wrote db/migrate/20261212070000_benchdog_split_customer_name_expand.rb',
    )
    expect(result.output).toContain('wrote benchdog/migrate/split_customer_name.lock.json')
    expect(result.output).toContain('wrote benchdog/migrate/split_customer_name.cleanup.md')
    expect(readdirSync(join(dir, 'db/migrate'))).toEqual([
      '20261212070000_benchdog_split_customer_name_expand.rb',
    ])
  })

  it('keeps the expand migration and adds the contract migration on a later compile', async () => {
    const dir = app()
    await migrateCompile({ dir, plan, now: NOW })
    const later = new Date('2027-01-20T10:00:00Z')
    const result = await migrateCompile({ dir, plan, now: later, contract: true })
    expect(result.code).toBe(0)
    expect(readdirSync(join(dir, 'db/migrate')).sort()).toEqual([
      '20261212070000_benchdog_split_customer_name_expand.rb',
      '20270120100001_benchdog_split_customer_name_contract.rb',
    ])
  })

  it('takes the next free version when the app has the version of the time', async () => {
    const dir = app()
    await migrateInit({ dir, migrator: 'rails', now: NOW })
    await migrateCompile({ dir, plan, now: NOW })
    expect(readdirSync(join(dir, 'db/migrate')).sort()).toEqual([
      '20261212070000_create_benchdog_migrate_ledger.rb',
      '20261212070001_benchdog_split_customer_name_expand.rb',
    ])
  })

  it('checks a plan and writes no file', async () => {
    const dir = app()
    const result = await migrateCompile({ dir, plan, check: true })
    expect(result.output).toMatch(/^The plan split_customer_name is valid\. Hash: [0-9a-f]{64}\n$/)
    expect(readdirSync(dir)).toEqual(['Gemfile.lock'])
  })

  it('prints the problems of a plan and writes no file', async () => {
    const dir = app()
    mkdirSync(join(dir, 'plans'))
    const bad = join(dir, 'plans/bad.yaml')
    writeFileSync(bad, readFileSync(plan, 'utf8').replace('ramp: [1, 10, 50, 100]', 'ramp: [9, 3]'))
    const result = await migrateCompile({ dir, plan: bad, now: NOW })
    expect(result.code).toBe(1)
    expect(result.output).toContain('ramp_order')
    expect(readdirSync(dir).sort()).toEqual(['Gemfile.lock', 'plans'])
  })
})
