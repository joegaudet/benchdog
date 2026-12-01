import type { AddressInfo } from 'node:net'

import { adminApiContract } from '@benchdog-ts/api-tests'
import { contractOptions } from '@benchdog-ts/api-tests/fixture'
import Fastify from 'fastify'

import { benchdog } from '../src/index.js'

adminApiContract('Fastify', async () => {
  const app = Fastify()
  await app.register(benchdog, { ...contractOptions(), prefix: '/benchdog/api' })
  await app.listen({ port: 0, host: '127.0.0.1' })
  const { port } = app.server.address() as AddressInfo
  return {
    baseUrl: `http://127.0.0.1:${port}/benchdog/api`,
    close: async () => {
      app.server.closeAllConnections()
      await app.close()
    },
  }
})
