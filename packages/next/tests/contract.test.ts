import { adminApiContract } from '@benchdog-ts/api-tests'
import { contractOptions, listenNode } from '@benchdog-ts/api-tests/fixture'
import { toNodeHandler } from '@benchdog-ts/express'

import { benchdog } from '../src/index.js'

// A Next.js route at app/benchdog/api/[...path]/route.ts exports these handlers.
adminApiContract('Next.js route handlers', async () => {
  const route = benchdog({ ...contractOptions(), basePath: '/benchdog/api' })
  return listenNode(
    toNodeHandler(request => {
      const method = request.method as 'GET' | 'POST' | 'PUT' | 'DELETE'
      return route[method](request)
    }),
    '/benchdog/api',
  )
})
