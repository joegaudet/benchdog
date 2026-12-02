import { MemoryStore, MemoryUsageStore } from '@benchdog-ts/core'
import type { Expression, Flag } from '@benchdog-ts/core'
import { createAdminApi } from '@benchdog-ts/admin-api'
import type { References, Role } from '@benchdog-ts/admin-api'
import type { TestContext } from '@ember/test-helpers'

import type ApiService from 'benchdog-dashboard/services/api'

export interface Backend {
  store: MemoryStore
  usage: MemoryUsageStore
  /** The signed-in user. Change it before `visit` to test another role. */
  user: { id: string; name?: string }
  roles: Record<string, Record<string, Role>>
  /** The code references for `GET /references`. Without them, the API gives 404. */
  references?: References
  seed(env: string, flag: Flag): Promise<void>
  seedSegment(env: string, name: string, expression: Expression): Promise<void>
}

/** Points the dashboard at the real admin API handler, with a store in memory. */
export function setupBackend(hooks: NestedHooks): () => Backend {
  let backend: Backend
  hooks.beforeEach(function (this: TestContext) {
    const store = new MemoryStore()
    const usage = new MemoryUsageStore()
    backend = {
      store,
      usage,
      user: { id: 'alice', name: 'Alice' },
      roles: {
        alice: { development: 'admin', production: 'admin', regulated: 'admin' },
        val: { development: 'viewer', production: 'viewer', regulated: 'viewer' },
        eve: { development: 'editor', production: 'viewer', regulated: 'editor' },
        amy: { regulated: 'approver' },
      },
      seed: async (env, flag) => {
        await store.write(
          env,
          { kind: 'putFlag', flag },
          { actor: { id: 'seed' }, source: 'code', reason: 'seed' },
        )
      },
      seedSegment: async (env, name, expression) => {
        await store.write(
          env,
          { kind: 'putSegment', name, expression },
          { actor: { id: 'seed' }, source: 'code', reason: 'seed' },
        )
      },
    }
    const options = {
      store,
      environments: [
        { name: 'development', promotesTo: 'production' },
        { name: 'production' },
        { name: 'regulated', protected: true },
      ],
      usage,
      authenticate: () => backend.user,
      roleFor: (user: { id: string }, env: string) => backend.roles[user.id]?.[env] ?? null,
      basePath: '/api',
    }
    const handle = createAdminApi(options)
    const withReferences = createAdminApi({
      ...options,
      references: async () => backend.references!,
    })
    const api = this.owner.lookup('service:api') as ApiService
    api.use((url, init) =>
      (backend.references && url.endsWith('/references') ? withReferences : handle)(
        new Request(url, init),
      ),
    )
  })
  return () => backend
}

export const field = (path: string, control = 'input, textarea') =>
  `[data-test-fw-field="${path}"] :is(${control})`
