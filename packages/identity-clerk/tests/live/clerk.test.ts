import { describe, expect, it } from 'vitest'

import { clerkIdentity } from '../../src/index.js'

// BENCHDOG_LIVE_CLERK_DOMAIN is the Frontend API host. The secret is a development secret key.
const domain = process.env.BENCHDOG_LIVE_CLERK_DOMAIN!
const secret = process.env.BENCHDOG_LIVE_CLERK_CLIENT_SECRET!

const api = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const response = await fetch(`https://api.clerk.com/v1${path}`, {
    ...init,
    headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
  })
  if (!response.ok) throw new Error(`Clerk ${path}: ${response.status} ${await response.text()}`)
  return (await response.json()) as T
}

describe('Clerk (live)', () => {
  it('maps a real session token', async () => {
    const user = await api<{ id: string }>('/users', {
      method: 'POST',
      body: JSON.stringify({
        external_id: `benchdog-${Date.now()}`,
        skip_password_requirement: true,
        email_address: [`benchdog+${Date.now()}@example.com`],
      }),
    })
    try {
      const session = await api<{ id: string }>('/sessions', {
        method: 'POST',
        body: JSON.stringify({ user_id: user.id }),
      })
      const { jwt } = await api<{ jwt: string }>(`/sessions/${session.id}/tokens`, {
        method: 'POST',
      })
      const principal = await clerkIdentity({ issuer: `https://${domain}` }).principalFrom({
        token: jwt,
      })
      expect(principal).toMatchObject({ id: user.id, kind: 'user' })
    } finally {
      await api(`/users/${user.id}`, { method: 'DELETE' })
    }
  })
})
