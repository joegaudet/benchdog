import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

import { SignJWT, exportJWK, generateKeyPair } from 'jose'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { oidcIdentity } from '../src/index.js'

// A local issuer: a JWKS and a discovery document on a random port.
const keys = await generateKeyPair('RS256')
const other = await generateKeyPair('RS256')
let issuer = ''
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json')
  if (req.url === '/.well-known/openid-configuration')
    res.end(JSON.stringify({ issuer, jwks_uri: `${issuer}/jwks` }))
  else if (req.url === '/jwks')
    res.end(
      JSON.stringify({ keys: [{ ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256' }] }),
    )
  else res.writeHead(404).end('{}')
})
beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())))

const sign = (
  claims: Record<string, unknown>,
  opts: { key?: CryptoKey; exp?: string; aud?: string; iss?: string } = {},
) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(opts.iss ?? issuer)
    .setAudience(opts.aud ?? 'api')
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '5m')
    .sign(opts.key ?? keys.privateKey)

describe('oidcIdentity', () => {
  const identity = () => oidcIdentity({ issuer, audience: 'api', claims: { rolesClaim: 'roles' } })

  it('makes a principal from a valid token, with JWKS discovery', async () => {
    const token = await sign({ sub: 'u1', roles: ['viewer'], email: 'a@b' })
    expect(await identity().principalFrom({ token })).toEqual({
      id: 'u1',
      kind: 'user',
      roles: ['viewer'],
      permissions: [],
      attributes: { email: 'a@b' },
    })
  })

  it('gives null for a wrong issuer, a wrong audience, an old token or another key', async () => {
    const id = identity()
    for (const token of [
      await sign({ sub: 'u1' }, { iss: 'https://evil.example.com' }),
      await sign({ sub: 'u1' }, { aud: 'other' }),
      await sign({ sub: 'u1' }, { exp: '-1m' }),
      await sign({ sub: 'u1' }, { key: other.privateKey }),
      'not-a-token',
    ])
      expect(await id.principalFrom({ token })).toBeNull()
  })

  it('gives null for a token with no subject', async () => {
    expect(await identity().principalFrom({ token: await sign({}) })).toBeNull()
  })

  it('maps claims that the host library already checked', async () => {
    expect(await identity().principalFrom({ claims: { sub: 'u2', roles: ['a'] } })).toMatchObject({
      id: 'u2',
      roles: ['a'],
    })
    expect(await identity().principalFrom(null)).toBeNull()
  })

  it('makes a service principal from a client-credentials token (M2M)', async () => {
    const token = await sign({
      sub: 'c1@clients',
      gty: 'client-credentials',
      scope: 'invoice:read',
    })
    expect(await identity().principalFrom({ token })).toMatchObject({
      id: 'c1@clients',
      kind: 'service',
      permissions: ['invoice.read'],
    })
  })
})
