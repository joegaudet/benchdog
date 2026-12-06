import { randomUUID } from 'node:crypto'

import { engineVectors } from '@benchdog-ts/authz-tests'
import { OpenFgaClient } from '@openfga/sdk'
import { describe, expect, it } from 'vitest'

import { openFgaEngine, syncOpenFga } from '../../src/index.js'

const url = process.env.BENCHDOG_TEST_OPENFGA_URL
if (!url) throw new Error('Set BENCHDOG_TEST_OPENFGA_URL (see scripts/authz-services.sh).')

async function store() {
  const { id } = await new OpenFgaClient({ apiUrl: url! }).createStore({
    name: `benchdog-${randomUUID()}`,
  })
  return id
}

engineVectors(
  'openFgaEngine',
  async policy => {
    const storeId = await store()
    const { modelId } = await syncOpenFga(policy, { url: url!, storeId })
    return openFgaEngine({ url: url!, storeId, modelId })
  },
  { engine: 'openfga', reportsPolicy: false },
)

describe('syncOpenFga', () => {
  it('writes only the changes on a second sync, and deletes the old tuples', async () => {
    const storeId = await store()
    const p = { id: 'u1', kind: 'user' as const, roles: ['viewer'], attributes: {} }
    const r = { kind: 'invoice', id: 'i1', attributes: {} }
    const first = await syncOpenFga(
      { roles: { viewer: { permissions: ['invoice.read'] } }, rules: [] },
      { url: url!, storeId },
    )
    expect(first.written).toBeGreaterThan(0)
    let engine = openFgaEngine({ url: url!, storeId, modelId: first.modelId })
    expect((await engine.check(p, 'read', r)).allow).toBe(true)

    const second = await syncOpenFga(
      { roles: { viewer: { permissions: ['project.read'] } }, rules: [] },
      { url: url!, storeId },
    )
    expect(second).toMatchObject({ written: 1, deleted: 1 })
    engine = openFgaEngine({ url: url!, storeId, modelId: second.modelId })
    expect((await engine.check(p, 'read', r)).allow).toBe(false)
  })
})
