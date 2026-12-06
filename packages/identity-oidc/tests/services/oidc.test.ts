import { describe, expect, it } from 'vitest'

import { oidcIdentity } from '../../src/index.js'

const url = process.env.BENCHDOG_TEST_OIDC_URL
if (!url) throw new Error('Set BENCHDOG_TEST_OIDC_URL (see scripts/authz-services.sh).')

// mock-oauth2-server: the issuer is `<url>/default`, and the audience of a client-credentials
// token is the requested scope.
const issuer = `${url}/default`

async function token(scope: string) {
  const response = await fetch(`${issuer}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: 'svc',
      client_secret: 's',
      scope,
    }),
  })
  return ((await response.json()) as { access_token: string }).access_token
}

describe('oidcIdentity against mock-oauth2-server', () => {
  it('checks a real token with the discovered JWKS', async () => {
    const identity = oidcIdentity({ issuer, audience: 'api' })
    expect(await identity.principalFrom({ token: await token('api') })).toMatchObject({
      id: 'svc',
      kind: 'user',
    })
  })

  it('gives null for a token for another audience', async () => {
    const identity = oidcIdentity({ issuer, audience: 'api' })
    expect(await identity.principalFrom({ token: await token('other') })).toBeNull()
  })

  it('gives null for a token from another issuer', async () => {
    const identity = oidcIdentity({ issuer: `${url}/second`, audience: 'api' })
    expect(await identity.principalFrom({ token: await token('api') })).toBeNull()
  })
})
