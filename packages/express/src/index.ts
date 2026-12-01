import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'

import { createAdminApi } from '@benchdog-ts/admin-api'
import type { AdminApiOptions } from '@benchdog-ts/admin-api'

type FetchHandler = (request: Request) => Promise<Response>

interface NodeRequest extends IncomingMessage {
  /** Set by Express: the path where the router is mounted. */
  baseUrl?: string
  /** Set by express.json() and other body parsers. */
  body?: unknown
}

const toRequest = (req: NodeRequest, path: string): Request => {
  const host = req.headers.host ?? 'localhost'
  const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0] ?? 'http'
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    for (const v of Array.isArray(value) ? value : [value]) headers.append(name, v)
  }
  const method = req.method ?? 'GET'
  const init: RequestInit & { duplex?: 'half' } = { method, headers }
  if (method !== 'GET' && method !== 'HEAD') {
    if (req.body !== undefined && req.readableEnded) {
      // A body parser read the stream first.
      init.body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body)
      headers.delete('content-length')
    } else {
      init.body = Readable.toWeb(req) as ReadableStream
      init.duplex = 'half'
    }
  }
  return new Request(new URL(path, `${proto}://${host}`), init)
}

const send = async (response: Response, res: ServerResponse): Promise<void> => {
  res.statusCode = response.status
  response.headers.forEach((value, name) => res.setHeader(name, value))
  if (!response.body) {
    res.end()
    return
  }
  res.flushHeaders()
  const body = Readable.fromWeb(response.body as NodeReadableStream)
  // A client that goes away (for example from the flag stream) stops the body.
  res.on('close', () => body.destroy())
  body.pipe(res)
}

/** Serves a Fetch handler on a plain Node `http` server. */
export function toNodeHandler(handler: FetchHandler) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    handler(toRequest(req, req.url ?? '/'))
      .then(response => send(response, res))
      .catch(error => {
        res.statusCode = 500
        res.end()
        console.error(error)
      })
  }
}

/**
 * Express middleware for the Benchdog admin and client API. Mount it where the dashboard looks
 * for the API:
 *
 * ```ts
 * app.use('/benchdog/api', benchdog({ store, environments, authenticate, roleFor }))
 * ```
 */
export function benchdog(options: Omit<AdminApiOptions, 'basePath'>) {
  const handler = createAdminApi(options)
  return (req: NodeRequest, res: ServerResponse, next: (error?: unknown) => void): void => {
    // Inside a mounted router, req.url is the path below the mount point.
    handler(toRequest(req, req.url ?? '/'))
      .then(response => send(response, res))
      .catch(next)
  }
}

export type { AdminApiOptions, EnvironmentConfig, Role, User } from '@benchdog-ts/admin-api'
