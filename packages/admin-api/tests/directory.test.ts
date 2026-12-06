import { MemoryGrantStore } from '@benchdog-ts/authz'
import type { DirectoryAdapter, DirectoryUser } from '@benchdog-ts/authz'
import { contractOptions } from '@benchdog-ts/api-tests/fixture'
import { AUTHZ_ADMIN_POLICY } from '@benchdog-ts/authz-tests/admin'
import { describe, expect, it } from 'vitest'

import { authzAdmin } from '../src/authz.js'
import { createAdminApi } from '../src/index.js'

/** A directory in memory, for the routes. */
function memoryDirectory(): DirectoryAdapter & { users: Map<string, DirectoryUser> } {
  const users = new Map<string, DirectoryUser>([
    ['u1', { id: 'u1', email: 'ana@example.com', name: 'Ana' }],
    ['u2', { id: 'u2', email: 'bo@example.com' }],
  ])
  return {
    users,
    list: async ({ query } = {}) => ({
      users: [...users.values()].filter(u => !query || u.email!.includes(query)),
    }),
    get: async id => users.get(id) ?? null,
    invite: async ({ email }) => {
      users.set(`u${users.size + 1}`, { id: `u${users.size + 1}`, email })
      return { id: `u${users.size}` }
    },
    block: async id => void (users.get(id)!.blocked = true),
    unblock: async id => void (users.get(id)!.blocked = false),
    remove: async id => void users.delete(id),
    setIdpRoles: async (id, roles) => void (users.get(id)!.roles = roles),
  }
}

describe('the directory routes (decision 12)', () => {
  const setup = () => {
    const directory = memoryDirectory()
    const handle = createAdminApi({
      ...contractOptions(),
      authz: authzAdmin({ store: new MemoryGrantStore(), policy: AUTHZ_ADMIN_POLICY, directory }),
    })
    const call = async (user: string, method: string, path: string, body?: unknown) => {
      const r = await handle(
        new Request(`http://x${path}`, {
          method,
          headers: {
            authorization: `Bearer ${user}`,
            ...(body ? { 'content-type': 'application/json' } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
      )
      return {
        status: r.status,
        body: (r.status === 204 ? null : await r.json()) as Record<string, unknown>,
      }
    }
    return { directory, call }
  }

  it('lists and finds the users of the directory', async () => {
    const { call } = setup()
    expect((await call('val', 'GET', '/authz/users')).body).toEqual({
      users: [
        { id: 'u1', email: 'ana@example.com', name: 'Ana' },
        { id: 'u2', email: 'bo@example.com' },
      ],
    })
    expect((await call('val', 'GET', '/authz/users?q=bo')).body).toMatchObject({
      users: [{ id: 'u2' }],
    })
    expect((await call('val', 'GET', '/authz/users/u1')).body).toMatchObject({ id: 'u1' })
    expect((await call('val', 'GET', '/authz/users/zz')).status).toBe(404)
  })

  it('needs authz.user.manage (admin) to change a user', async () => {
    const { call } = setup()
    expect((await call('val', 'POST', '/authz/users/u1/block', { reason: 'r' })).status).toBe(403)
  })

  it('invites, blocks, unblocks, sets the IdP roles and removes', async () => {
    const { call, directory } = setup()
    expect(
      (
        await call('alice', 'POST', '/authz/users/invite', {
          email: 'cy@example.com',
          reason: 'New hire',
        })
      ).status,
    ).toBe(201)
    expect([...directory.users.values()].some(u => u.email === 'cy@example.com')).toBe(true)
    expect((await call('alice', 'POST', '/authz/users/u1/block', { reason: 'Left' })).status).toBe(
      200,
    )
    expect(directory.users.get('u1')!.blocked).toBe(true)
    expect(
      (await call('alice', 'POST', '/authz/users/u1/unblock', { reason: 'Back' })).status,
    ).toBe(200)
    expect(directory.users.get('u1')!.blocked).toBe(false)
    expect(
      (await call('alice', 'PUT', '/authz/users/u1/idp-roles', { roles: ['viewer'], reason: 'r' }))
        .status,
    ).toBe(200)
    expect(directory.users.get('u1')!.roles).toEqual(['viewer'])
    expect((await call('alice', 'DELETE', '/authz/users/u2', { reason: 'Gone' })).status).toBe(204)
    expect(directory.users.has('u2')).toBe(false)
  })

  it('gives 422 for an invite with no email, and 404 with no directory', async () => {
    const { call } = setup()
    expect((await call('alice', 'POST', '/authz/users/invite', { reason: 'r' })).status).toBe(422)
    const bare = createAdminApi({
      ...contractOptions(),
      authz: authzAdmin({ store: new MemoryGrantStore(), policy: AUTHZ_ADMIN_POLICY }),
    })
    const r = await bare(
      new Request('http://x/authz/users/u1/block', {
        method: 'POST',
        headers: { authorization: 'Bearer alice', 'content-type': 'application/json' },
        body: JSON.stringify({ reason: 'r' }),
      }),
    )
    expect(r.status).toBe(404)
  })
})
