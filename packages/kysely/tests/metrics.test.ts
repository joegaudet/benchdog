import { PGlite } from '@electric-sql/pglite'
import { metricStoreContract } from '@benchdog-ts/store-tests'
import { Kysely, PGliteDialect } from 'kysely'
import { Migrator } from 'kysely/migration'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { KyselyMetricStore, metricMigrations } from '../src/index.js'
import type { MetricTables } from '../src/index.js'

const db = new Kysely<MetricTables>({ dialect: new PGliteDialect({ pglite: new PGlite() }) })

beforeAll(async () => {
  const { error } = await new Migrator({
    db,
    provider: { getMigrations: async () => metricMigrations },
  }).migrateToLatest()
  if (error) throw error
})
afterAll(() => db.destroy())

metricStoreContract('KyselyMetricStore (PGlite)', () => new KyselyMetricStore(db))

describe('KyselyMetricStore', () => {
  it('keeps one row for each minute, so two writers add to one total', async () => {
    const store = new KyselyMetricStore(db)
    const s = {
      flag: 'f',
      variation: 'on',
      metric: 'm',
      count: 1,
      sum: 2,
      at: '2026-12-07T10:00:10Z',
    }
    await Promise.all([
      store.record('rows', [s]),
      store.record('rows', [{ ...s, at: '2026-12-07T10:00:50Z' }]),
    ])
    const rows = await db
      .selectFrom('benchdog_metrics')
      .selectAll()
      .where('environment', '=', 'rows')
      .execute()
    expect(rows.map(r => [r.count, r.sum])).toEqual([[2, 4]])
  })
})
