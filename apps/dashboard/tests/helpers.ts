import { MemoryStore, MemoryUsageStore } from '@benchdog-ts/core'
import type { Expression, Flag, GroupRegistry } from '@benchdog-ts/core'
import { createAdminApi } from '@benchdog-ts/admin-api'
import type { AudienceOptions, References, Role } from '@benchdog-ts/admin-api'
import { fillIn, triggerKeyEvent } from '@ember/test-helpers'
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
  /** The groups that the app has in code. Add to this object before `visit`. */
  groups: GroupRegistry
  /** The `audience` option of the API. Add to this object before `visit`. */
  audience: AudienceOptions
  /** Set it before `visit` for a backend that does not have the audience API. */
  noAudience?: boolean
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
      groups: {},
      audience: {},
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
      groups: backend.groups,
      audience: backend.audience,
    }
    const handle = createAdminApi(options)
    const withReferences = createAdminApi({
      ...options,
      references: async () => backend.references!,
    })
    const api = this.owner.lookup('service:api') as ApiService
    api.use(async (url, init) => {
      const path = new URL(url).pathname
      if (backend.noAudience && /\/(audience|actors|check)$/.test(path))
        return new Response(null, { status: 404 })
      const response = await (
        backend.references && path.endsWith('/references') ? withReferences : handle
      )(new Request(url, init))
      if (!backend.noAudience || !path.endsWith('/capabilities')) return response
      const { audience: _audience, ...rest } = (await response.json()) as Record<string, unknown>
      return Response.json(rest)
    })
  })
  return () => backend
}

export const field = (path: string, control = 'input, textarea') =>
  `[data-test-fw-field="${path}"] :is(${control})`

/** Types an id in a chip field, then adds it with Enter. */
export async function addActor(id: string, input = '[data-test-fw-field="actors"] input') {
  await fillIn(input, id)
  await triggerKeyEvent(input, 'keydown', 'Enter')
}
