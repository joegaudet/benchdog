import { claimsVectors } from '@benchdog-ts/authz-tests'
import { describe, expect, it } from 'vitest'

import { commonAttributes, mapOidcClaims, readPath, scopePermissions } from '../src/index.js'

claimsVectors('oidc', (claims, config) => mapOidcClaims(claims, config))

describe('the claim helpers', () => {
  it('reads a dot path', () => {
    expect(readPath({ a: { b: [1] } }, 'a.b')).toEqual([1])
    expect(readPath({ 'https://x.dev/roles': ['r'] }, 'https://x.dev/roles')).toEqual(['r'])
    expect(readPath({ a: 1 }, 'a.b')).toBeUndefined()
  })

  it('turns scopes into permissions (SPEC 11.8)', () => {
    expect(scopePermissions('invoice:read  report:export openid')).toEqual([
      'invoice.read',
      'report.export',
    ])
    expect(scopePermissions(undefined)).toEqual([])
  })

  it('keeps only the common attributes that the token has', () => {
    expect(commonAttributes({ email: 'a@b', acr: '1', x: 2 })).toEqual({ email: 'a@b', acr: '1' })
  })
})
