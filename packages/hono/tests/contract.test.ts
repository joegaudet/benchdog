import type { AddressInfo } from 'node:net'

import { adminApiContract } from '@benchdog-ts/api-tests'
import { contractOptions } from '@benchdog-ts/api-tests/fixture'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'

import { benchdog } from '../src/index.js'

adminApiContract('Hono', async () => {
  const app = new Hono()
  app.all('/benchdog/api/*', benchdog({ ...contractOptions(), basePath: '/benchdog/api' }))
  return new Promise(resolve => {
    const server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, info => {
      resolve({
        baseUrl: `http://127.0.0.1:${(info as AddressInfo).port}/benchdog/api`,
        close: () => new Promise<void>(done => server.close(() => done())),
      })
    })
  })
})
