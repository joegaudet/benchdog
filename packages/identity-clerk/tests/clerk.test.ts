import { claimsVectors } from '@benchdog-ts/authz-tests'
import { describe, expect, it } from 'vitest'

import { clerkIdentity, fromClerkAuth, mapClerkClaims } from '../src/index.js'

claimsVectors('clerk', claims => mapClerkClaims(claims))

describe('clerkIdentity', () => {
  it('maps the session claims of auth()', async () => {
    const identity = clerkIdentity({ issuer: 'https://clerk.example.com' })
    const input = fromClerkAuth({
      userId: 'user_1',
      sessionClaims: { sub: 'user_1', v: 2, o: { id: 'org_1', rol: 'admin' } },
    })
    expect(await identity.principalFrom(input)).toMatchObject({
      id: 'user_1',
      tenant: 'org_1',
      roles: ['admin'],
    })
  })

  it('gives null when no user is signed in', async () => {
    expect(fromClerkAuth({ userId: null, sessionClaims: null })).toBeNull()
  })
})
