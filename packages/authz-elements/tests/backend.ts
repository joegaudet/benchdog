import { authzAdmin } from '@benchdog-ts/admin-api/authz'
import { createAdminApi } from '@benchdog-ts/admin-api'
import { MemoryGrantStore } from '@benchdog-ts/authz'
import { contractOptions } from '@benchdog-ts/api-tests/fixture'
import { AUTHZ_ADMIN_POLICY } from '@benchdog-ts/authz-tests/admin'

/** The real admin API with Authz, as a fetch handler; `alice` is signed in. */
export async function backend() {
  const store = new MemoryGrantStore()
  await store.grant({ subject: 'u1', role: 'viewer', tenant: 'acme' })
  await store.grant({ subject: 'u2', role: 'accountant', tenant: 'acme' })
  await store.grant({ subject: 'u3', role: 'viewer', tenant: 'other' })
  const handle = createAdminApi({
    ...contractOptions(),
    basePath: '/api',
    authz: authzAdmin({
      store,
      policy: AUTHZ_ADMIN_POLICY,
      listUsers: () => [{ id: 'u1', name: 'Ana' }, { id: 'u2', name: 'Bo' }, { id: 'u3' }],
    }),
  })
  const fetch = (url: string, init: RequestInit = {}) =>
    handle(
      new Request(url, { ...init, headers: { ...init.headers, authorization: 'Bearer alice' } }),
    )
  return { store, fetch, base: 'http://host.test/api' }
}
