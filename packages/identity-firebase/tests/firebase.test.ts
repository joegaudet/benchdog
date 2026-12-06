import { claimsVectors } from '@benchdog-ts/authz-tests'
import { describe, expect, it } from 'vitest'

import { firebaseIdentity, fromFirebaseIdToken, mapFirebaseClaims } from '../src/index.js'

claimsVectors('firebase', claims => mapFirebaseClaims(claims))

describe('firebaseIdentity', () => {
  it('uses the project for the issuer and the audience, and the Google JWKS', () => {
    expect(firebaseIdentity.settings({ projectId: 'demo' })).toEqual({
      issuer: 'https://securetoken.google.com/demo',
      audience: 'demo',
      jwksUri:
        'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
    })
  })

  it('reads a token that firebase-admin checked', () => {
    expect(fromFirebaseIdToken({ sub: 'u', uid: 'u' })).toEqual({ claims: { sub: 'u', uid: 'u' } })
    expect(fromFirebaseIdToken(undefined)).toBeNull()
  })
})
