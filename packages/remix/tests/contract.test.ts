import { adminApiContract } from '@benchdog-ts/api-tests'
import { contractOptions, listenNode } from '@benchdog-ts/api-tests/fixture'
import { toNodeHandler } from '@benchdog-ts/express'

import { benchdog } from '../src/index.js'

// A splat route (routes/benchdog.api.$.ts) exports this loader and action.
adminApiContract('Remix / React Router', async () => {
  const { loader, action } = benchdog({ ...contractOptions(), basePath: '/benchdog/api' })
  return listenNode(
    toNodeHandler(request =>
      request.method === 'GET' ? loader({ request }) : action({ request }),
    ),
    '/benchdog/api',
  )
})
