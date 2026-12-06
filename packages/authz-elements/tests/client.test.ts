import { describe, expect, it } from 'vitest'

import { ElementsClient } from '../src/index.js'
import { backend } from './backend.js'

describe('ElementsClient (on the Authz admin API)', () => {
  it('lists the members of a tenant with their roles', async () => {
    const { fetch, base } = await backend()
    const client = new ElementsClient({ base, fetch })
    expect(await client.members('acme')).toEqual([
      { id: 'u1', name: 'Ana', roles: ['viewer'] },
      { id: 'u2', name: 'Bo', roles: ['accountant'] },
    ])
  })

  it('lists the roles that a picker can give', async () => {
    const { fetch, base } = await backend()
    expect(await new ElementsClient({ base, fetch }).roles()).toEqual(['accountant', 'viewer'])
  })

  it('sets the one role of a member in a tenant, and removes it', async () => {
    const { fetch, base, store } = await backend()
    const client = new ElementsClient({ base, fetch })
    await client.setRole('u1', 'acme', 'accountant', 'Promotion')
    expect(await client.members('acme')).toContainEqual({
      id: 'u1',
      name: 'Ana',
      roles: ['accountant'],
    })
    await client.setRole('u1', 'acme', null, 'Left the team')
    expect((await client.members('acme')).map(m => m.id)).toEqual(['u2'])
    expect((await store.auditLog()).at(-1)).toMatchObject({
      action: 'authz.grant.delete',
      reason: 'Left the team',
    })
  })
})
