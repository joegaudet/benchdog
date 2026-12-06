import { claimsVectors } from '@benchdog-ts/authz-tests'
import { describe, expect, it } from 'vitest'

import { fromAuthKit, mapWorkosClaims, workosIdentity } from '../src/index.js'

claimsVectors('workos', claims => mapWorkosClaims(claims))

describe('workosIdentity', () => {
  it('uses the AuthKit issuer and JWKS of the client', () => {
    expect(workosIdentity.settings({ clientId: 'client_1' })).toEqual({
      issuer: 'https://api.workos.com/user_management/client_1',
      jwksUri: 'https://api.workos.com/sso/jwks/client_1',
    })
  })

  it('reads the access token of an AuthKit session', () => {
    expect(fromAuthKit({ user: { id: 'u' }, accessToken: 't' })).toEqual({ token: 't' })
    expect(fromAuthKit({ user: null })).toBeNull()
  })
})
