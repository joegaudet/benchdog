import { describe, expect, it } from 'vitest'

import { AuthzClient, createAuthz, decisionKey, decisionsFor, memoryEngine } from '../src/index.js'
import type { Policy, Principal } from '../src/index.js'

const policy: Policy = {
  roles: { viewer: { permissions: ['invoice.read'] } },
  rules: [
    {
      name: 'own',
      effect: 'allow',
      permissions: ['invoice.void'],
      when: { eq: [{ ref: 'resource.attributes.ownerId' }, { ref: 'principal.id' }] },
    },
  ],
}
const val: Principal = { id: 'val', kind: 'user', roles: ['viewer'], attributes: {} }

describe('decisionsFor (on the server)', () => {
  it('gives the decisions of the checks, by key, and the principal', async () => {
    const authz = createAuthz({ engine: memoryEngine(policy) })
    const payload = await decisionsFor(authz, val, [
      { action: 'read', resource: { kind: 'invoice', attributes: {} } },
      { action: 'void', resource: { kind: 'invoice', id: 'i1', attributes: { ownerId: 'val' } } },
      { action: 'void', resource: { kind: 'invoice', id: 'i2', attributes: { ownerId: 'zed' } } },
    ])
    expect(payload).toEqual({
      principal: { id: 'val', kind: 'user', roles: ['viewer'] },
      decisions: { 'read:invoice': true, 'void:invoice:i1': true, 'void:invoice:i2': false },
    })
  })

  it('gives no principal and no decisions with no principal', async () => {
    const authz = createAuthz({ engine: memoryEngine(policy) })
    expect(await decisionsFor(authz, null, [])).toEqual({ principal: null, decisions: {} })
  })
})

describe('AuthzClient (in the browser)', () => {
  it('reads a decision by id, then by kind; no decision is a no', () => {
    const client = new AuthzClient({
      principal: { id: 'val', kind: 'user', roles: [] },
      decisions: { 'read:invoice': true, 'void:invoice:i1': true, 'void:invoice': false },
    })
    expect(client.can('read', 'invoice', 'i9')).toBe(true)
    expect(client.can('void', 'invoice', 'i1')).toBe(true)
    expect(client.can('void', 'invoice', 'i2')).toBe(false)
    expect(client.can('delete', 'invoice')).toBe(false)
    expect(client.signedIn).toBe(true)
  })

  it('tells the listeners when the decisions change', () => {
    const client = new AuthzClient()
    let calls = 0
    const stop = client.subscribe(() => calls++)
    client.set({ principal: null, decisions: { 'read:doc': true } })
    expect(client.can('read', 'doc')).toBe(true)
    expect(client.signedIn).toBe(false)
    stop()
    client.set({ principal: null, decisions: {} })
    expect(calls).toBe(1)
  })

  it('has one key format', () => {
    expect(decisionKey('read', 'invoice')).toBe('read:invoice')
    expect(decisionKey('read', 'invoice', 'i1')).toBe('read:invoice:i1')
  })
})
