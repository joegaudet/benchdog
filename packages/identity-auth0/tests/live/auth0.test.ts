import { describe, expect, it } from 'vitest'

import { auth0Identity } from '../../src/index.js'

const domain = process.env.BENCHDOG_LIVE_AUTH0_DOMAIN!
const clientId = process.env.BENCHDOG_LIVE_AUTH0_CLIENT_ID!
const clientSecret = process.env.BENCHDOG_LIVE_AUTH0_CLIENT_SECRET!
const audience = process.env.BENCHDOG_LIVE_AUTH0_AUDIENCE ?? `https://${domain}/api/v2/`

describe('Auth0 (live)', () => {
  it('makes a service principal from a real client-credentials token', async () => {
    const response = await fetch(`https://${domain}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
        audience,
      }),
    })
    expect(response.ok).toBe(true)
    const { access_token: token } = (await response.json()) as { access_token: string }
    const principal = await auth0Identity({ domain, audience }).principalFrom({ token })
    expect(principal).toMatchObject({ id: `${clientId}@clients`, kind: 'service' })
  })
})
