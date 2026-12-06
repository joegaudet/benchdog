import { claimsVectors } from '@benchdog-ts/authz-tests'
import { describe, expect, it } from 'vitest'

import {
  fromSupabaseClaims,
  fromSupabaseSession,
  mapSupabaseClaims,
  supabaseIdentity,
} from '../src/index.js'

claimsVectors('supabase', claims => mapSupabaseClaims(claims))

describe('supabaseIdentity', () => {
  it('uses the project URL for the issuer and the JWKS', () => {
    expect(supabaseIdentity.settings({ url: 'https://abc.supabase.co/' })).toEqual({
      issuer: 'https://abc.supabase.co/auth/v1',
      jwksUri: 'https://abc.supabase.co/auth/v1/.well-known/jwks.json',
      audience: 'authenticated',
    })
  })

  it('reads the result of getClaims() and a session', () => {
    expect(fromSupabaseClaims({ data: { claims: { sub: 'u' } }, error: null })).toEqual({
      claims: { sub: 'u' },
    })
    expect(fromSupabaseClaims({ data: null, error: new Error('x') })).toBeNull()
    expect(fromSupabaseSession({ access_token: 't' })).toEqual({ token: 't' })
    expect(fromSupabaseSession(null)).toBeNull()
  })
})
