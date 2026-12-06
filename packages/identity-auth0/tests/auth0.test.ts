import { claimsVectors } from '@benchdog-ts/authz-tests'
import { describe, expect, it } from 'vitest'

import {
  auth0Identity,
  fromExpressOpenidConnect,
  fromNextjsAuth0,
  mapAuth0Claims,
} from '../src/index.js'

claimsVectors('auth0', (claims, config) => mapAuth0Claims(claims, config))

describe('auth0Identity', () => {
  it('maps the claims that an Auth0 library checked', async () => {
    const identity = auth0Identity({ domain: 'example.us.auth0.com', audience: 'api' })
    expect(
      await identity.principalFrom({ claims: { sub: 'auth0|1', permissions: ['invoice:read'] } }),
    ).toMatchObject({ id: 'auth0|1', permissions: ['invoice.read'] })
  })
})

describe('the readers', () => {
  it('reads the access token of a nextjs-auth0 session, or its user claims', () => {
    expect(fromNextjsAuth0({ user: { sub: 'u' }, tokenSet: { accessToken: 't' } })).toEqual({
      token: 't',
    })
    expect(fromNextjsAuth0({ user: { sub: 'u' } })).toEqual({ claims: { sub: 'u' } })
    expect(fromNextjsAuth0(null)).toBeNull()
  })

  it('reads the access token of express-openid-connect, or the ID token claims', () => {
    expect(fromExpressOpenidConnect({ oidc: { accessToken: { access_token: 't' } } })).toEqual({
      token: 't',
    })
    expect(fromExpressOpenidConnect({ oidc: { idTokenClaims: { sub: 'u' } } })).toEqual({
      claims: { sub: 'u' },
    })
    expect(fromExpressOpenidConnect({})).toBeNull()
  })
})
