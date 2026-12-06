import { describe, expect, it } from 'vitest'

import { authorize, createAuthz, deniedBody, memoryEngine } from '../src/index.js'
import type { Principal } from '../src/index.js'

const authz = createAuthz({
  engine: memoryEngine({ roles: { viewer: { permissions: ['doc.read'] } }, rules: [] }),
})
const val: Principal = { id: 'val', kind: 'user', roles: ['viewer'], attributes: {} }
const doc = { kind: 'doc', id: 'd1', attributes: {} }

describe('authorize', () => {
  it('is 401 with no principal', async () => {
    expect(await authorize(authz, null, 'read', doc)).toEqual({ status: 401 })
  })

  it('is 200 with the decision when the check allows', async () => {
    expect(await authorize(authz, val, 'read', doc)).toMatchObject({
      status: 200,
      principal: val,
      decision: { allow: true },
    })
  })

  it('is 403 with the decision when the check denies', async () => {
    expect(await authorize(authz, val, 'delete', doc)).toMatchObject({
      status: 403,
      decision: { reason: 'NO_MATCH' },
    })
  })
})

describe('deniedBody', () => {
  it('has the error, and the reason and the policy for a 403', () => {
    expect(deniedBody({ status: 401 })).toEqual({ error: 'unauthenticated' })
    expect(
      deniedBody({
        status: 403,
        decision: { allow: false, reason: 'DENY', policy: 'rule:x', trace: [] },
      }),
    ).toEqual({
      error: 'forbidden',
      reason: 'DENY',
      policy: 'rule:x',
    })
  })
})
