// An Express app. It loads Express with `require`, after the instrumentations patch it. The tests
// find each line by its `next line:` comment.
import { createRequire } from 'node:module'

import type express from 'express'
import type { NextFunction, Request, Response } from 'express'

import { serverTiming, tracedRoute } from '../../src/index.js'
import { chargeCard } from './shop.js'

const require = createRequire(import.meta.url)

/** The shop app: an HTML page, a JSON route and a route that fails. */
export function shopApp(): express.Express {
  const load = require('express') as typeof express
  const app = load()
  app.use(serverTiming())
  app.get(
    '/checkout',
    // next line: route
    tracedRoute(function checkoutPage(_req: Request, res: Response) {
      res.type('html').send('<h1>Checkout</h1>')
    }),
  )
  app.get('/api/cart', (_req: Request, res: Response) => {
    res.json({ items: 0 })
  })
  app.get(
    '/orders',
    tracedRoute(async function createOrder() {
      chargeCard()
    }),
  )
  app.use((_error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).type('text').send('Failed')
  })
  return app
}
