import { describe, expect, it } from 'vitest'

import { fromAuthJsToken, fromPassportUser } from '../src/index.js'

describe('the generic readers', () => {
  it('reads the JWT of Auth.js (the `jwt` callback keeps the profile claims)', () => {
    expect(fromAuthJsToken({ sub: 'u', roles: ['a'] })).toEqual({
      claims: { sub: 'u', roles: ['a'] },
    })
    expect(fromAuthJsToken(null)).toBeNull()
  })

  it('reads the claims that a Passport strategy put on req.user', () => {
    expect(fromPassportUser({ user: { claims: { sub: 'u' } } }, u => u.claims)).toEqual({
      claims: { sub: 'u' },
    })
    expect(fromPassportUser({}, () => ({ sub: 'x' }))).toBeNull()
  })
})
