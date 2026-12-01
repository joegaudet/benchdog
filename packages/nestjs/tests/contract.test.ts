import 'reflect-metadata'
import type { AddressInfo } from 'node:net'

import { adminApiContract } from '@benchdog-ts/api-tests'
import { contractOptions } from '@benchdog-ts/api-tests/fixture'
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'

import { useBenchdog } from '../src/index.js'

// The decorator called as a function, so this test needs no legacy decorators.
class AppModule {}
Module({})(AppModule)

adminApiContract('NestJS', async () => {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false })
  useBenchdog(app, '/benchdog/api', contractOptions())
  await app.listen(0, '127.0.0.1')
  const { port } = app.getHttpServer().address() as AddressInfo
  return {
    baseUrl: `http://127.0.0.1:${port}/benchdog/api`,
    close: async () => {
      app.getHttpServer().closeAllConnections()
      await app.close()
    },
  }
})
