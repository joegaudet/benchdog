import { MemoryChangeFeed, clientPayload, verifyAuditChain } from '@benchdog-ts/core'
import type {
  Actor,
  AuditAction,
  AuditInput,
  AuditSource,
  ChangeFeed,
  Change,
  Expression,
  Flag,
  FlagSet,
  FlagStore,
  GroupRegistry,
} from '@benchdog-ts/core'

import { validateExpression, validateFlag } from './validators.js'

/** A dashboard role in one environment. */
export type Role = 'viewer' | 'editor' | 'approver' | 'admin'

/** The signed-in user, as the host sees it. */
export interface User {
  id: string
  name?: string
}

/** An environment of the host. The order is the promotion order. */
export interface EnvironmentConfig {
  name: string
  protected?: boolean
  promotesTo?: string | null
}

/** Options for {@link createAdminApi}. */
export interface AdminApiOptions {
  store: FlagStore
  environments: EnvironmentConfig[]
  /** Finds the signed-in user from the request (a session cookie, a token). */
  authenticate(request: Request): Promise<User | null> | User | null
  /** The user's role in an environment, or `null` for no access. */
  roleFor(user: User, environment: string): Promise<Role | null> | Role | null
  /** The actor for `GET /client`. Default: `{ id: user.id }`, or no actor. */
  actorFor?(request: Request, user: User | null): Promise<Actor | undefined> | Actor | undefined
  /** Each write publishes here. `GET /stream` listens here. */
  feed?: ChangeFeed
  groups?: GroupRegistry
  /** The path where the API is mounted, for example `/benchdog/api`. */
  basePath?: string
  /** The backend name in `GET /capabilities`. */
  backend?: string
  /** The interval of the keep-alive comment on `GET /stream`. Default 25 seconds. */
  keepAliveMs?: number
}

type Code =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'PRECONDITION_FAILED'
  | 'INVALID'
  | 'CAPABILITY_MISSING'

class Problem extends Error {
  constructor(
    readonly status: number,
    readonly code: Code,
    message: string,
  ) {
    super(message)
  }
}

const RANK: Record<Role, number> = { viewer: 1, editor: 2, approver: 3, admin: 4 }
const SOURCES = new Set<AuditSource>(['dashboard', 'cli'])

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })

const problem = (p: Problem) =>
  new Response(
    JSON.stringify({ type: 'about:blank', title: p.message, status: p.status, code: p.code }),
    { status: p.status, headers: { 'content-type': 'application/problem+json' } },
  )

const invalid = (message: string) => new Problem(422, 'INVALID', message)

const readReason = (value: unknown): string => {
  if (typeof value !== 'string' || value.trim() === '' || value.length > 1000) {
    throw invalid('A reason (1 to 1000 characters) is required')
  }
  return value
}

const readBody = async (request: Request): Promise<Record<string, unknown>> => {
  try {
    const body: unknown = await request.json()
    if (body && typeof body === 'object' && !Array.isArray(body))
      return body as Record<string, unknown>
  } catch {
    // Falls through to the error below.
  }
  throw invalid('The body must be a JSON object')
}

/** Each variation key that a flag names must exist (SPEC section 5.3). */
function checkVariations(flag: Flag): void {
  const keys = new Set((flag.variations ?? [{ key: 'off' }, { key: 'on' }]).map(v => v.key))
  const named = [
    flag.offVariation ?? 'off',
    flag.onVariation ?? 'on',
    ...serveKeys(flag.fallthrough),
    ...(flag.rules ?? []).flatMap(rule => serveKeys(rule.serve)),
    ...(flag.schedule ?? []).flatMap(step => serveKeys(step.set.fallthrough)),
  ]
  for (const key of named) {
    if (!keys.has(key))
      throw invalid(`The flag names the variation "${key}", which it does not have`)
  }
}

const serveKeys = (serve: Flag['fallthrough']): string[] =>
  !serve ? [] : 'variation' in serve ? [serve.variation] : serve.rollout.map(r => r.variation)

/** Does the expression call `Segment` with this name? */
function usesSegment(expression: Expression | undefined, name: string): boolean {
  if (expression === null || expression === undefined || typeof expression !== 'object')
    return false
  return Object.entries(expression).some(([fn, args]) => {
    const list = Array.isArray(args) ? args : [args]
    if (fn === 'Segment' && list[0] === name) return true
    return list.some(arg => usesSegment(arg, name))
  })
}

function segmentUsers(set: FlagSet, name: string): string[] {
  const flags = Object.values(set.flags)
    .filter(flag =>
      [
        flag.gates?.expression,
        ...(flag.rules ?? []).map(r => r.expression),
        ...(flag.schedule ?? []).map(s => s.set.gates?.expression),
      ].some(e => usesSegment(e, name)),
    )
    .map(flag => `flag "${flag.key}"`)
  const segments = Object.entries(set.segments ?? {})
    .filter(([other, e]) => other !== name && usesSegment(e, name))
    .map(([other]) => `segment "${other}"`)
  return [...flags, ...segments]
}

/**
 * Creates the Benchdog admin and client API (`spec/openapi.yaml`) as one Fetch handler:
 * `(request: Request) => Promise<Response>`.
 */
export function createAdminApi(options: AdminApiOptions): (request: Request) => Promise<Response> {
  const { store, environments } = options
  const feed = options.feed ?? new MemoryChangeFeed()
  const basePath = (options.basePath ?? '').replace(/\/$/, '')
  const keepAliveMs = options.keepAliveMs ?? 25_000
  const known = new Map(environments.map(e => [e.name, e]))

  const environment = (name: string): string => {
    if (!known.has(name)) throw new Problem(404, 'NOT_FOUND', `No environment "${name}"`)
    return name
  }

  const signedIn = async (request: Request): Promise<User> => {
    const user = await options.authenticate(request)
    if (!user) throw new Problem(401, 'UNAUTHENTICATED', 'Sign in first')
    return user
  }

  const need = async (user: User, env: string, role: Role) => {
    const actual = await options.roleFor(user, env)
    if (!actual || RANK[actual] < RANK[role]) {
      throw new Problem(403, 'FORBIDDEN', `This needs the ${role} role in ${env}`)
    }
  }

  const etag = async (env: string) => `"${await store.version(env)}"`

  const checkIfMatch = async (request: Request, env: string) => {
    const expected = request.headers.get('if-match')
    if (expected && expected !== '*' && expected !== (await etag(env))) {
      throw new Problem(412, 'PRECONDITION_FAILED', 'The flag set changed after you read it')
    }
  }

  const auditInput = (
    request: Request,
    user: User,
    reason: string,
    action?: AuditAction,
  ): AuditInput => {
    const source = request.headers.get('x-benchdog-source') as AuditSource | null
    return {
      actor: { id: user.id, ...(user.name ? { name: user.name } : {}) },
      source: source && SOURCES.has(source) ? source : 'api',
      reason,
      ...(action ? { action } : {}),
    }
  }

  const write = async (env: string, change: Change, input: AuditInput) => {
    try {
      await store.write(env, change, input)
    } catch (e) {
      if (e instanceof Error && e.name === 'NotFoundError')
        throw new Problem(404, 'NOT_FOUND', e.message)
      throw e
    }
    await feed.publish(env)
  }

  const flagIn = async (env: string, key: string): Promise<Flag> => {
    const flag = (await store.load(env)).flags[key]
    if (!flag) throw new Problem(404, 'NOT_FOUND', `No flag "${key}" in ${env}`)
    return flag
  }

  const stream = (env: string): Response => {
    let cleanup = () => {}
    const encoder = new TextEncoder()
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (text: string) => controller.enqueue(encoder.encode(text))
        send(': connected\n\n')
        const unsubscribe = feed.subscribe(env, () =>
          send(`event: change\ndata: ${JSON.stringify({ environment: env })}\n\n`),
        )
        const timer = setInterval(() => send(': keep-alive\n\n'), keepAliveMs)
        cleanup = () => {
          unsubscribe()
          clearInterval(timer)
        }
      },
      cancel() {
        cleanup()
      },
    })
    return new Response(body, {
      headers: {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      },
    })
  }

  type Handler = (request: Request, params: string[], url: URL) => Promise<Response>
  const routes: [string, RegExp, Handler][] = [
    [
      'GET',
      /^\/capabilities$/,
      async request => {
        await signedIn(request)
        return json({ backend: options.backend ?? 'benchdog', capabilities: store.capabilities })
      },
    ],
    [
      'GET',
      /^\/me$/,
      async request => {
        const user = await signedIn(request)
        const roles: Record<string, Role> = {}
        for (const e of environments) {
          const role = await options.roleFor(user, e.name)
          if (role) roles[e.name] = role
        }
        return json({ user, roles })
      },
    ],
    [
      'GET',
      /^\/environments$/,
      async request => {
        await signedIn(request)
        return json({
          environments: environments.map(e => ({
            name: e.name,
            protected: e.protected ?? false,
            promotesTo: e.promotesTo ?? null,
          })),
        })
      },
    ],
    [
      'GET',
      /^\/environments\/([^/]+)\/flags$/,
      async (request, [name]) => {
        const user = await signedIn(request)
        const env = environment(name!)
        await need(user, env, 'viewer')
        return json(await store.load(env), 200, { etag: await etag(env) })
      },
    ],
    [
      'GET',
      /^\/environments\/([^/]+)\/flags\/([^/]+)$/,
      async (request, [name, key]) => {
        const user = await signedIn(request)
        const env = environment(name!)
        await need(user, env, 'viewer')
        return json(await flagIn(env, key!), 200, { etag: await etag(env) })
      },
    ],
    [
      'PUT',
      /^\/environments\/([^/]+)\/flags\/([^/]+)$/,
      async (request, [name, key]) => {
        const user = await signedIn(request)
        const env = environment(name!)
        await need(user, env, 'editor')
        const body = await readBody(request)
        const reason = readReason(body.reason)
        if (!validateFlag(body.flag)) {
          const first = validateFlag.errors?.[0]
          throw invalid(
            `The flag is not valid: ${first?.instancePath || '/'} ${first?.message ?? ''}`.trim(),
          )
        }
        const flag = body.flag as Flag
        if (flag.key !== key)
          throw invalid(`The body key "${flag.key}" is not the path key "${key}"`)
        checkVariations(flag)
        await checkIfMatch(request, env)
        await write(env, { kind: 'putFlag', flag }, auditInput(request, user, reason))
        return json(flag, 200, { etag: await etag(env) })
      },
    ],
    [
      'DELETE',
      /^\/environments\/([^/]+)\/flags\/([^/]+)$/,
      async (request, [name, key], url) => {
        const user = await signedIn(request)
        const env = environment(name!)
        await need(user, env, 'editor')
        const reason = readReason(url.searchParams.get('reason'))
        await checkIfMatch(request, env)
        await write(env, { kind: 'deleteFlag', key: key! }, auditInput(request, user, reason))
        return new Response(null, { status: 204 })
      },
    ],
    [
      'POST',
      /^\/environments\/([^/]+)\/flags\/([^/]+)\/kill$/,
      async (request, [name, key]) => {
        const user = await signedIn(request)
        const env = environment(name!)
        const body = await readBody(request)
        const reason = readReason(body.reason)
        const targets = body.allEnvironments === true ? environments.map(e => e.name) : [env]
        await flagIn(env, key!)
        const found: [string, Flag][] = []
        for (const target of targets) {
          const flag = (await store.load(target)).flags[key!]
          if (!flag) continue
          await need(user, target, 'editor')
          found.push([target, flag])
        }
        for (const [target, flag] of found) {
          await write(
            target,
            { kind: 'putFlag', flag: { ...flag, enabled: false } },
            auditInput(request, user, reason, 'flag.kill'),
          )
        }
        return json(await flagIn(env, key!))
      },
    ],
    [
      'POST',
      /^\/environments\/([^/]+)\/flags\/([^/]+)\/promote$/,
      async (request, [name, key]) => {
        const user = await signedIn(request)
        const env = environment(name!)
        await need(user, env, 'viewer')
        const body = await readBody(request)
        const reason = readReason(body.reason)
        if (typeof body.to !== 'string' || !known.has(body.to))
          throw invalid('"to" must be an environment')
        await need(user, body.to, 'editor')
        const flag = await flagIn(env, key!)
        await write(
          body.to,
          { kind: 'putFlag', flag },
          auditInput(request, user, reason, 'flag.promote'),
        )
        return json(flag)
      },
    ],
    [
      'PUT',
      /^\/environments\/([^/]+)\/segments\/([^/]+)$/,
      async (request, [name, segment]) => {
        const user = await signedIn(request)
        const env = environment(name!)
        await need(user, env, 'editor')
        const body = await readBody(request)
        const reason = readReason(body.reason)
        if (!('expression' in body) || !validateExpression(body.expression))
          throw invalid('The expression is not valid')
        await write(
          env,
          { kind: 'putSegment', name: segment!, expression: body.expression as Expression },
          auditInput(request, user, reason),
        )
        return json({ name: segment, expression: body.expression })
      },
    ],
    [
      'DELETE',
      /^\/environments\/([^/]+)\/segments\/([^/]+)$/,
      async (request, [name, segment], url) => {
        const user = await signedIn(request)
        const env = environment(name!)
        await need(user, env, 'editor')
        const reason = readReason(url.searchParams.get('reason'))
        const users = segmentUsers(await store.load(env), segment!)
        if (users.length > 0)
          throw new Problem(409, 'CONFLICT', `The segment is in use: ${users.join(', ')}`)
        await write(
          env,
          { kind: 'deleteSegment', name: segment! },
          auditInput(request, user, reason),
        )
        return new Response(null, { status: 204 })
      },
    ],
    [
      'GET',
      /^\/environments\/([^/]+)\/audit$/,
      async (request, [name], url) => {
        const user = await signedIn(request)
        const env = environment(name!)
        await need(user, env, 'viewer')
        const q = url.searchParams
        const limit = Math.min(Math.max(Number(q.get('limit') ?? 50) || 50, 1), 500)
        const before = q.has('before') ? Number(q.get('before')) : Infinity
        const matching = (await store.auditLog(env))
          .reverse()
          .filter(e => e.seq < before)
          .filter(e => !q.has('flag') || e.flag === q.get('flag'))
          .filter(e => !q.has('actor') || e.actor.id === q.get('actor'))
        const entries = matching.slice(0, limit)
        return json({ entries, next: matching.length > limit ? entries.at(-1)!.seq : null })
      },
    ],
    [
      'GET',
      /^\/environments\/([^/]+)\/audit\/verify$/,
      async (request, [name]) => {
        const user = await signedIn(request)
        const env = environment(name!)
        await need(user, env, 'viewer')
        return json(await verifyAuditChain(await store.auditLog(env)))
      },
    ],
    [
      'GET',
      /^\/client$/,
      async (request, _params, url) => {
        const user = await options.authenticate(request)
        const env = environment(url.searchParams.get('env') ?? environments[0]!.name)
        const actor = options.actorFor
          ? await options.actorFor(request, user)
          : user
            ? { id: user.id }
            : undefined
        const set = await store.load(env)
        return json(clientPayload(set, actor ? { actor } : {}, { groups: options.groups }))
      },
    ],
    [
      'GET',
      /^\/stream$/,
      async (_request, _params, url) =>
        stream(environment(url.searchParams.get('env') ?? environments[0]!.name)),
    ],
  ]

  return async request => {
    const url = new URL(request.url)
    if (!url.pathname.startsWith(basePath))
      return problem(new Problem(404, 'NOT_FOUND', 'Not found'))
    const path = url.pathname.slice(basePath.length) || '/'
    try {
      for (const [method, pattern, handler] of routes) {
        const match = pattern.exec(path)
        if (match && method === request.method) {
          return await handler(request, match.slice(1).map(decodeURIComponent), url)
        }
      }
      throw new Problem(404, 'NOT_FOUND', `No route for ${request.method} ${path}`)
    } catch (e) {
      if (e instanceof Problem) return problem(e)
      throw e
    }
  }
}
