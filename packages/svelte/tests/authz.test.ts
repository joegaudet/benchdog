import { AuthzClient } from '@benchdog-ts/authz'
import { get } from 'svelte/store'
import { describe, expect, it } from 'vitest'

import { can, principal } from '../src/authz.js'

describe('Svelte authz stores', () => {
  it('give the decision and the principal, and update', () => {
    const client = new AuthzClient({
      principal: { id: 'val', kind: 'user', roles: ['viewer'] },
      decisions: { 'read:invoice': true, 'void:invoice:i1': true },
    })
    const canVoid = can(client, 'void', 'invoice', 'i1')
    const who = principal(client)
    expect(get(canVoid)).toBe(true)
    expect(get(who)?.id).toBe('val')
    const seen: boolean[] = []
    const stop = canVoid.subscribe(v => seen.push(v))
    client.set({ principal: null, decisions: {} })
    expect(seen).toEqual([true, false])
    expect(get(who)).toBeNull()
    stop()
  })
})
