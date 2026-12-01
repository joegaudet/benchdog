import { MemoryStore, MemoryUsageStore } from '@benchdog-ts/core'
import type { Flag } from '@benchdog-ts/core'
import { createAdminApi } from '@benchdog-ts/admin-api'
import type { Role } from '@benchdog-ts/admin-api'
import type { TestContext } from '@ember/test-helpers'

import type ApiService from 'benchdog-dashboard/services/api'

export interface Backend {
  store: MemoryStore
  usage: MemoryUsageStore
  /** The signed-in user. Change it before `visit` to test another role. */
  user: { id: string; name?: string }
  roles: Record<string, Record<string, Role>>
  seed(env: string, flag: Flag): Promise<void>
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
    }
    const handle = createAdminApi({
      store,
      environments: [
        { name: 'development', promotesTo: 'production' },
        { name: 'production' },
        { name: 'regulated', protected: true },
      ],
      usage,
      authenticate: () => backend.user,
      roleFor: (user, env) => backend.roles[user.id]?.[env] ?? null,
      basePath: '/api',
    })
    const api = this.owner.lookup('service:api') as ApiService
    api.use((url, init) => handle(new Request(url, init)))
  })
  return () => backend
}

export const field = (path: string, control = 'input, textarea') =>
  `[data-test-fw-field="${path}"] :is(${control})`
