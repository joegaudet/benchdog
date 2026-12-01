import type { AddressInfo } from 'node:net'

import { MemoryStore } from '@benchdog-ts/core'
import { CONTRACT_FIXTURE, adminApiContract } from '@benchdog-ts/api-tests'
import express from 'express'

import { benchdog } from '../src/index.js'

type Name = keyof typeof CONTRACT_FIXTURE.roles

const fixture = () => ({
  store: new MemoryStore(),
  environments: CONTRACT_FIXTURE.environments.map(e => ({ ...e })),
  authenticate(request: Request) {
    const id = request.headers.get('authorization')?.replace(/^Bearer /, '')
    return id && id in CONTRACT_FIXTURE.roles ? { id } : null
  },
  roleFor(user: { id: string }, environment: string) {
    const roles = CONTRACT_FIXTURE.roles[user.id as Name] as Record<
      string,
      'admin' | 'editor' | 'approver' | 'viewer'
    >
    return roles[environment] ?? null
  },
  cronSecret: CONTRACT_FIXTURE.cronSecret,
  actorFor(_request: Request, user: { id: string } | null) {
    return user ? { id: `user:${user.id}` } : undefined
  },
})

const listen = (app: express.Express, mount: string) =>
  new Promise<{ baseUrl: string; close(): Promise<void> }>(resolve => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      resolve({
        baseUrl: `http://127.0.0.1:${port}${mount}`,
        close: () =>
          new Promise<void>(done => {
            server.closeAllConnections()
            server.close(() => done())
          }),
      })
    })
  })

adminApiContract('Express', async () => {
  const app = express()
  app.use('/benchdog/api', benchdog(fixture()))
  return listen(app, '/benchdog/api')
})

adminApiContract('Express after express.json()', async () => {
  const app = express()
  app.use(express.json())
  app.use('/benchdog/api', benchdog(fixture()))
  return listen(app, '/benchdog/api')
})
