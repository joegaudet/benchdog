import { randomUUID } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { workosIdentity } from '../../src/index.js'

const clientId = process.env.BENCHDOG_LIVE_WORKOS_CLIENT_ID!
const apiKey = process.env.BENCHDOG_LIVE_WORKOS_CLIENT_SECRET!

const api = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const response = await fetch(`https://api.workos.com${path}`, {
    ...init,
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
  })
  if (!response.ok) throw new Error(`WorkOS ${path}: ${response.status} ${await response.text()}`)
  return (response.status === 204 ? undefined : await response.json()) as T
}

describe('WorkOS (live)', () => {
  it('maps a real AuthKit access token', async () => {
    const password = `Bd-${randomUUID()}`
    const email = `benchdog+${Date.now()}@example.com`
    const user = await api<{ id: string }>('/user_management/users', {
      method: 'POST',
      body: JSON.stringify({ email, password, email_verified: true }),
    })
    try {
      const auth = await api<{ access_token: string }>('/user_management/authenticate', {
        method: 'POST',
        body: JSON.stringify({
          grant_type: 'password',
          client_id: clientId,
          client_secret: apiKey,
          email,
          password,
        }),
      })
      const principal = await workosIdentity({ clientId }).principalFrom({
        token: auth.access_token,
      })
      expect(principal).toMatchObject({ id: user.id, kind: 'user' })
    } finally {
      await api(`/user_management/users/${user.id}`, { method: 'DELETE' })
    }
  })
})
