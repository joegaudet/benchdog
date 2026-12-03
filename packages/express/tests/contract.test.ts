import type { AddressInfo } from 'node:net'

import { adminApiContract, observeApiContract } from '@benchdog-ts/api-tests'
import { contractOptions, observeContractOptions } from '@benchdog-ts/api-tests/fixture'
import express from 'express'

import { benchdog } from '../src/index.js'

const fixture = contractOptions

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

observeApiContract('Express', async observe => {
  const app = express()
  app.use('/benchdog/api', benchdog(observeContractOptions(observe)))
  return listen(app, '/benchdog/api')
})
