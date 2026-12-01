import { MemoryStore } from '@benchdog-ts/core'
import { describe, expect, it } from 'vitest'

import { createAdminApi } from '../src/index.js'

const api = (basePath?: string) =>
  createAdminApi({
    store: new MemoryStore(),
    environments: [{ name: 'production' }],
    authenticate: () => ({ id: 'alice' }),
    roleFor: () => 'admin',
    ...(basePath ? { basePath } : {}),
  })

describe('createAdminApi', () => {
  it('serves below its base path', async () => {
    const handle = api('/benchdog/api')
    const ok = await handle(new Request('http://x/benchdog/api/environments'))
    expect(ok.status).toBe(200)
    const outside = await handle(new Request('http://x/environments'))
    expect(outside.status).toBe(404)
  })

  it('gives a problem for an unknown route', async () => {
    const r = await api()(new Request('http://x/nope'))
    expect(r.status).toBe(404)
    expect(await r.json()).toMatchObject({ status: 404, code: 'NOT_FOUND' })
  })

  it('refuses a body that is not JSON', async () => {
    const r = await api()(
      new Request('http://x/environments/production/flags/a', { method: 'PUT', body: '{nope' }),
    )
    expect(r.status).toBe(422)
  })

  it('records the dashboard as the source when the header says so', async () => {
    const store = new MemoryStore()
    const handle = createAdminApi({
      store,
      environments: [{ name: 'production' }],
      authenticate: () => ({ id: 'alice', name: 'Alice' }),
      roleFor: () => 'admin',
    })
    await handle(
      new Request('http://x/environments/production/flags/a', {
        method: 'PUT',
        headers: { 'x-benchdog-source': 'dashboard' },
        body: JSON.stringify({ flag: { key: 'a' }, reason: 'r' }),
      }),
    )
    const [entry] = await store.auditLog('production')
    expect(entry!.source).toBe('dashboard')
    expect(entry!.actor).toEqual({ id: 'alice', name: 'Alice' })
  })

  it('does not trust an unknown source header', async () => {
    const store = new MemoryStore()
    const handle = createAdminApi({
      store,
      environments: [{ name: 'production' }],
      authenticate: () => ({ id: 'alice' }),
      roleFor: () => 'admin',
    })
    await handle(
      new Request('http://x/environments/production/flags/a', {
        method: 'PUT',
        headers: { 'x-benchdog-source': 'worker' },
        body: JSON.stringify({ flag: { key: 'a' }, reason: 'r' }),
      }),
    )
    expect((await store.auditLog('production'))[0]!.source).toBe('api')
  })
})
