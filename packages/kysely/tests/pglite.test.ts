import { PGlite } from '@electric-sql/pglite'
import { storeContract } from '@benchdog-ts/store-tests'
import { Kysely, PGliteDialect } from 'kysely'
import { Migrator } from 'kysely/migration'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { benchdogMigrations, KyselyStore } from '../src/index.js'
import type { BenchdogTables } from '../src/index.js'

// PGlite is Postgres in WebAssembly, in the test process: the gate runs the real SQL with no
// server. It has one session, so its transactions run one at a time. The race of real writers
// runs in tests/databases on a Postgres server.
const statements: string[] = []
const db = new Kysely<BenchdogTables>({
  dialect: new PGliteDialect({ pglite: new PGlite() }),
  log: event => void statements.push(event.query.sql),
})

beforeAll(async () => {
  const { error } = await new Migrator({
    db,
    provider: { getMigrations: async () => benchdogMigrations },
  }).migrateToLatest()
  if (error) throw error
})
afterAll(() => db.destroy())

storeContract('KyselyStore (PGlite)', () => new KyselyStore(db))

describe('KyselyStore on a pooler in transaction mode (Neon, Supavisor)', () => {
  it('keeps no session state: no SET, LISTEN, PREPARE, temp table or session lock', async () => {
    const store = new KyselyStore(db)
    statements.length = 0
    const e = `env-pool-${Date.now()}`
    await store.write(
      e,
      { kind: 'putFlag', flag: { key: 'a' } },
      { actor: { id: 'user:1' }, source: 'api' },
    )
    await store.write(
      e,
      { kind: 'putSegment', name: 's', expression: true },
      { actor: { id: 'user:1' }, source: 'api' },
    )
    await store.load(e)
    await store.version(e)
    await store.auditLog(e)
    expect(statements.length).toBeGreaterThan(0)
    const session =
      /^\s*(set|reset|listen|unlisten|prepare|discard)\b|pg_(try_)?advisory_lock|temp(orary)?\s+table/i
    expect(statements.filter(sql => session.test(sql))).toEqual([])
  })

  it('makes the tables of the Prisma store, so one database serves both stores', async () => {
    const tables = await db.introspection.getTables()
    const names = tables.map(t => t.name).filter(n => n.startsWith('benchdog_'))
    expect(names.sort()).toEqual(['benchdog_audit_entries', 'benchdog_flags', 'benchdog_segments'])
    const audit = tables.find(t => t.name === 'benchdog_audit_entries')!
    expect(audit.columns.map(c => [c.name, c.dataType, c.isNullable])).toEqual([
      ['environment', 'text', false],
      ['seq', 'int4', false],
      ['hash', 'text', false],
      ['at', 'timestamp', false],
      ['flag', 'text', true],
      ['data', 'text', false],
    ])
  })
})
