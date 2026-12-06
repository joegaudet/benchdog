import {
  createAuthz,
  memoryEngine,
  policyWithStoreRoles,
  sameGrant,
  verifyAuthzAuditChain,
} from '@benchdog-ts/authz'
import type {
  AuthzStore,
  DirectoryAdapter,
  Grant,
  GrantStore,
  Policy,
  Principal,
  Resource,
  RoleDefinition,
  StoreAuditInput,
} from '@benchdog-ts/authz'

import { DASHBOARD_PERMISSIONS, DASHBOARD_ROLES } from './index.js'
import type {
  AuthzAdminContext,
  AuthzAdminHandler,
  DashboardPermission,
  Role,
  User,
} from './index.js'

/** A change to the authz store, as an approval request keeps it. */
export type AuthzChange =
  | { kind: 'putRole'; name: string; role: RoleDefinition }
  | { kind: 'deleteRole'; name: string }
  | { kind: 'grant'; grant: Grant }
  | { kind: 'revoke'; grant: Grant }

export type AuthzApprovalState = 'pending' | 'rejected' | 'applied'

/** An authz change that waits for a second person (four eyes). */
export interface AuthzApproval {
  id: string
  state: AuthzApprovalState
  requestedBy: string
  requestedAt: string
  reason: string
  decidedBy: string | null
  decisionReason?: string
  change: AuthzChange
}

/** Where authz approval requests are kept. */
export interface AuthzApprovalStore {
  create(approval: AuthzApproval): Promise<void>
  get(id: string): Promise<AuthzApproval | undefined>
  list(state?: AuthzApprovalState): Promise<AuthzApproval[]>
  /** Moves a pending request to `next`. Gives `undefined` when it is not pending. */
  decide(
    id: string,
    next: Pick<AuthzApproval, 'state' | 'decidedBy' | 'decisionReason'>,
  ): Promise<AuthzApproval | undefined>
}

/** Authz approval requests in memory. */
export class MemoryAuthzApprovalStore implements AuthzApprovalStore {
  readonly #items = new Map<string, AuthzApproval>()
  async create(approval: AuthzApproval) {
    this.#items.set(approval.id, structuredClone(approval))
  }
  async get(id: string) {
    const item = this.#items.get(id)
    return item && structuredClone(item)
  }
  async list(state?: AuthzApprovalState) {
    return [...this.#items.values()]
      .filter(a => !state || a.state === state)
      .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))
      .map(a => structuredClone(a))
  }
  async decide(id: string, next: Pick<AuthzApproval, 'state' | 'decidedBy' | 'decisionReason'>) {
    const item = this.#items.get(id)
    if (!item || item.state !== 'pending') return undefined
    Object.assign(item, next)
    return structuredClone(item)
  }
}

/** The permissions of the authz admin routes. */
export type AuthzAdminPermission =
  'authz.read' | 'authz.role.write' | 'authz.grant.write' | 'authz.approve' | 'authz.user.manage'

export interface AuthzAdminOptions {
  store: AuthzStore
  /** The base policy in code (SPEC 11.2). The store roles are added to it (SPEC 11.10). */
  policy: Policy
  /** When true, each change waits for a second person. */
  protected?: boolean
  approvals?: AuthzApprovalStore
  /** The principal of a subject (for example from the directory), for effective and explain. */
  principalFor?(subject: string): Promise<Principal | null> | Principal | null
  /**
   * Who can do what. Default: read with a role in one environment or more; write with `admin`
   * in one environment or more; approve with `approver` or `admin` in one environment or more.
   * A8 changes the dashboard to use Authz itself (ADR 0105).
   */
  can?(
    user: User,
    permission: AuthzAdminPermission,
    context: AuthzAdminContext,
  ): boolean | Promise<boolean>
  /**
   * Grants for the dashboard itself (ADR 0105), for example `{ subject: 'val', role: 'editor',
   * tenant: 'development' }`: the tenant is the environment. They join the grant that the
   * `roleFor` shim makes from the role of the host. Deny wins (ADR 0104).
   */
  dashboardGrants?: GrantStore
  /** The policy of the dashboard. Default: `DASHBOARD_POLICY`. */
  dashboardPolicy?: Policy
  /** The users for the Users page. Default: the subjects of the grants. */
  listUsers?(): Promise<{ id: string; name?: string }[]> | { id: string; name?: string }[]
  /**
   * The IdP directory (decision 12): the Users page lists its users, and the user routes
   * invite, block, unblock and remove users and set their IdP roles. See the
   * `@benchdog-ts/directory-*` packages. With no directory, the user routes give 404.
   */
  directory?: DirectoryAdapter
}

/** The dashboard permissions as a policy: the four built-in roles (ADR 0105). */
export const DASHBOARD_POLICY: Policy = {
  roles: Object.fromEntries(
    (Object.entries(DASHBOARD_ROLES) as [Role, DashboardPermission[]][]).map(
      ([role, permissions]) => [role, { permissions: [...permissions] }],
    ),
  ),
  rules: [],
}

/** The authz admin permission → the dashboard permission that gives it. */
const ADMIN_PERMISSION: Record<AuthzAdminPermission, DashboardPermission> = {
  'authz.read': 'flag.read',
  'authz.role.write': 'authz.role.write',
  'authz.grant.write': 'authz.grant.write',
  'authz.approve': 'approval.approve',
  'authz.user.manage': 'authz.user.manage',
}

class Problem extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

const json = (body: unknown, status = 200) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: body === null ? {} : { 'content-type': 'application/json' },
  })

const invalid = (message: string) => new Problem(422, 'INVALID', message)

const PATTERN = /^(\*|[^\s.*]+(\.[^\s.*]+)*\.(\*|[^\s.*]+))$/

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

const readReason = (value: unknown): string => {
  if (typeof value !== 'string' || value.trim() === '' || value.length > 1000)
    throw invalid('A reason (1 to 1000 characters) is required')
  return value
}

const readRole = (body: Record<string, unknown>): RoleDefinition => {
  const { permissions, description } = body
  if (
    !Array.isArray(permissions) ||
    !permissions.every(p => typeof p === 'string' && PATTERN.test(p))
  )
    throw invalid('"permissions" must be a list of permission patterns (SPEC 11.1)')
  if (description !== undefined && typeof description !== 'string')
    throw invalid('"description" must be a string')
  return {
    permissions: permissions as string[],
    ...(description === undefined ? {} : { description }),
  }
}

const text = (x: unknown) => typeof x === 'string' && x !== ''

const readGrant = (value: unknown): Grant => {
  if (!value || typeof value !== 'object') throw invalid('"grant" is required')
  const g = value as Record<string, unknown>
  if (!text(g.subject) || !text(g.role)) throw invalid('A grant has a "subject" and a "role"')
  if (g.effect !== undefined && g.effect !== 'allow' && g.effect !== 'deny')
    throw invalid('"effect" is "allow" or "deny"')
  if (g.tenant !== undefined && !text(g.tenant)) throw invalid('"tenant" must be a string')
  const r = g.resource as Record<string, unknown> | undefined
  if (r !== undefined && (!r || !text(r.kind) || !text(r.id)))
    throw invalid('"resource" has a "kind" and an "id"')
  return {
    subject: g.subject as string,
    role: g.role as string,
    effect: g.effect === 'deny' ? 'deny' : 'allow',
    ...(g.tenant === undefined ? {} : { tenant: g.tenant as string }),
    ...(r === undefined ? {} : { resource: { kind: r.kind as string, id: r.id as string } }),
  }
}

const readResource = (value: unknown): Resource => {
  const r = value as Record<string, unknown> | undefined
  if (!r || !text(r.kind)) throw invalid('"resource" has a "kind"')
  const attributes = r.attributes ?? {}
  if (typeof attributes !== 'object' || Array.isArray(attributes))
    throw invalid('"attributes" must be an object')
  return {
    kind: r.kind as string,
    ...(text(r.id) ? { id: r.id as string } : {}),
    ...(text(r.tenant) ? { tenant: r.tenant as string } : {}),
    attributes: attributes as Record<string, unknown>,
  }
}

/** The authz admin routes for `createAdminApi({ authz })` (A6). */
export function authzAdmin(options: AuthzAdminOptions): AuthzAdminHandler {
  const { store } = options
  const approvals = options.approvals ?? new MemoryAuthzApprovalStore()

  // The dogfood (ADR 0105): the roleFor shim gives a grant for the environment, and the
  // dashboard grants join it.
  const dashboard = createAuthz({
    engine: memoryEngine(options.dashboardPolicy ?? DASHBOARD_POLICY),
    grants: {
      grantsFor: async () => [],
      grant: async () => {},
      revoke: async () => {},
      list: async () => [],
    },
  })
  const allows = async (
    user: User,
    permission: DashboardPermission,
    environment: string,
    context: AuthzAdminContext,
  ): Promise<boolean> => {
    const role = await context.roleFor(user, environment)
    const grants: Grant[] = [
      ...(role ? [{ subject: user.id, role, tenant: environment }] : []),
      ...((await options.dashboardGrants?.grantsFor(user.id)) ?? []),
    ]
    const principal = await createAuthz({
      engine: memoryEngine(options.dashboardPolicy ?? DASHBOARD_POLICY),
      grants: {
        grantsFor: async () => grants,
        grant: async () => {},
        revoke: async () => {},
        list: async () => grants,
      },
    }).principalFor(
      { id: user.id, kind: 'user', roles: [], attributes: {} },
      { tenant: environment },
    )
    const dot = permission.lastIndexOf('.')
    const decision = await dashboard.can(principal, permission.slice(dot + 1), {
      kind: permission.slice(0, dot),
      tenant: environment,
      attributes: {},
    })
    return decision.allow
  }
  const can =
    options.can ??
    (async (user: User, permission: AuthzAdminPermission, context: AuthzAdminContext) => {
      for (const e of context.environments)
        if (await allows(user, ADMIN_PERMISSION[permission], e.name, context)) return true
      return false
    })

  const policy = async (): Promise<Policy> =>
    policyWithStoreRoles(options.policy, await store.roles())
  const principalOf = async (subject: string): Promise<Principal> =>
    (await options.principalFor?.(subject)) ?? {
      id: subject,
      kind: 'user',
      roles: [],
      attributes: {},
    }

  const apply = async (change: AuthzChange, audit: StoreAuditInput) => {
    switch (change.kind) {
      case 'putRole':
        return store.putRole(change.name, change.role, audit)
      case 'deleteRole':
        return store.deleteRole(change.name, audit)
      case 'grant':
        return store.grant(change.grant, audit)
      case 'revoke':
        return store.revoke(change.grant, audit)
    }
  }

  return {
    allows,
    async handle(request, path, url, context) {
      const user = context.user
      const need = async (permission: AuthzAdminPermission): Promise<User> => {
        if (!user) throw new Problem(401, 'UNAUTHENTICATED', 'Sign in first')
        if (!(await can(user, permission, context)))
          throw new Problem(403, 'FORBIDDEN', `This needs ${permission}`)
        return user
      }
      const auditOf = (u: User, reason: string): StoreAuditInput => {
        const source = request.headers.get('x-benchdog-source')
        return {
          actor: { id: u.id, ...(u.name ? { name: u.name } : {}) },
          source: source === 'dashboard' || source === 'cli' ? source : 'api',
          reason,
        }
      }
      /** Applies a change, or keeps it as an approval request (202) when the store is protected. */
      const change = async (u: User, next: AuthzChange, reason: string, done: () => Response) => {
        if (options.protected) {
          const approval: AuthzApproval = {
            id: globalThis.crypto.randomUUID(),
            state: 'pending',
            requestedBy: u.id,
            requestedAt: new Date().toISOString(),
            reason,
            decidedBy: null,
            change: next,
          }
          await approvals.create(approval)
          return json(approval, 202)
        }
        await apply(next, auditOf(u, reason))
        return done()
      }
      const method = request.method
      let m: RegExpExecArray | null
      try {
        if (method === 'GET' && path === '/me') {
          if (!user) throw new Problem(401, 'UNAUTHENTICATED', 'Sign in first')
          const permissions: Record<string, string[]> = {}
          for (const e of context.environments) {
            const list: string[] = []
            for (const p of DASHBOARD_PERMISSIONS)
              if (await allows(user, p, e.name, context)) list.push(p)
            permissions[e.name] = list.sort()
          }
          return json({ permissions })
        }
        if (method === 'GET' && path === '/users' && options.directory) {
          await need('authz.read')
          const query = url.searchParams.get('q') ?? undefined
          const cursor = url.searchParams.get('cursor') ?? undefined
          return json(
            await options.directory.list({
              ...(query ? { query } : {}),
              ...(cursor ? { cursor } : {}),
            }),
          )
        }
        if ((m = /^\/users\/(invite|[^/]+)(?:\/(block|unblock|idp-roles))?$/.exec(path))) {
          const directory = options.directory
          if (!directory) throw new Problem(404, 'NOT_FOUND', 'The host has no directory adapter')
          const id = decodeURIComponent(m[1]!)
          if (method === 'GET' && !m[2] && id !== 'invite') {
            await need('authz.read')
            const found = await directory.get(id)
            if (!found) throw new Problem(404, 'NOT_FOUND', `No user "${id}"`)
            return json(found)
          }
          await need('authz.user.manage')
          const body = await readBody(request)
          readReason(body.reason)
          if (method === 'POST' && id === 'invite' && !m[2]) {
            if (!text(body.email)) throw invalid('"email" is required')
            const roles = Array.isArray(body.roles) ? body.roles.filter(text) : undefined
            return json(
              await directory.invite({
                email: body.email as string,
                ...(text(body.name) ? { name: body.name as string } : {}),
                ...(text(body.tenant) ? { tenant: body.tenant as string } : {}),
                ...(roles ? { roles: roles as string[] } : {}),
              }),
              201,
            )
          }
          if (method === 'POST' && m[2] === 'block')
            return (await directory.block(id), json({ id }))
          if (method === 'POST' && m[2] === 'unblock')
            return (await directory.unblock(id), json({ id }))
          if (method === 'PUT' && m[2] === 'idp-roles') {
            if (!Array.isArray(body.roles) || !body.roles.every(text))
              throw invalid('"roles" must be a list of role names')
            await directory.setIdpRoles(
              id,
              body.roles as string[],
              text(body.tenant) ? (body.tenant as string) : undefined,
            )
            return json({ id, roles: body.roles })
          }
          if (method === 'DELETE' && !m[2]) return (await directory.remove(id), json(null, 204))
        }
        if (method === 'GET' && path === '/users') {
          await need('authz.read')
          const users = options.listUsers
            ? await options.listUsers()
            : [...new Set((await store.list()).map(g => g.subject))].sort().map(id => ({ id }))
          return json({ users })
        }
        if (method === 'GET' && path === '/roles') {
          await need('authz.read')
          const roles = await store.roles()
          return json({ code: options.policy.roles, store: roles, roles: (await policy()).roles })
        }
        if ((m = /^\/roles\/([^/]+)$/.exec(path))) {
          const name = decodeURIComponent(m[1]!)
          if (method === 'PUT') {
            const u = await need('authz.role.write')
            const body = await readBody(request)
            const reason = readReason(body.reason)
            const role = readRole(body)
            return change(u, { kind: 'putRole', name, role }, reason, () => json({ name, ...role }))
          }
          if (method === 'DELETE') {
            const u = await need('authz.role.write')
            const reason = readReason((await readBody(request)).reason)
            if (!Object.hasOwn(await store.roles(), name))
              throw new Problem(404, 'NOT_FOUND', `No store role "${name}"`)
            return change(u, { kind: 'deleteRole', name }, reason, () => json(null, 204))
          }
        }
        if (method === 'GET' && path === '/grants') {
          await need('authz.read')
          const subject = url.searchParams.get('subject')
          return json({ grants: subject ? await store.grantsFor(subject) : await store.list() })
        }
        if (method === 'POST' && path === '/grants') {
          const u = await need('authz.grant.write')
          const body = await readBody(request)
          const reason = readReason(body.reason)
          const grant = readGrant(body.grant)
          const had = (await store.grantsFor(grant.subject)).some(g => sameGrant(g, grant))
          return change(u, { kind: 'grant', grant }, reason, () => json({ grant }, had ? 200 : 201))
        }
        if (method === 'POST' && path === '/grants/revoke') {
          const u = await need('authz.grant.write')
          const body = await readBody(request)
          const reason = readReason(body.reason)
          const grant = readGrant(body.grant)
          if (!(await store.grantsFor(grant.subject)).some(g => sameGrant(g, grant)))
            throw new Problem(404, 'NOT_FOUND', 'No such grant')
          return change(u, { kind: 'revoke', grant }, reason, () => json({ grant }))
        }
        if (method === 'GET' && (m = /^\/subjects\/([^/]+)\/effective$/.exec(path))) {
          await need('authz.read')
          const subject = decodeURIComponent(m[1]!)
          const tenant = url.searchParams.get('tenant') ?? undefined
          const kind = url.searchParams.get('kind')
          const id = url.searchParams.get('id')
          const current = await policy()
          const principal = await createAuthz({
            engine: memoryEngine(current),
            grants: store,
          }).principalFor(await principalOf(subject), {
            ...(tenant ? { tenant } : {}),
            ...(kind ? { resource: { kind, ...(id ? { id } : {}) } } : {}),
          })
          const permissions = new Set(principal.permissions ?? [])
          for (const r of principal.roles)
            for (const p of current.roles[r]?.permissions ?? []) permissions.add(p)
          return json({
            subject,
            ...(tenant ? { tenant } : {}),
            roles: principal.roles,
            permissions: [...permissions].sort(),
          })
        }
        if (method === 'POST' && path === '/explain') {
          await need('authz.read')
          const body = await readBody(request)
          if (!text(body.subject) || !text(body.action))
            throw invalid('"subject" and "action" are required')
          const ctx = (body.context ?? {}) as Record<string, unknown>
          const authz = createAuthz({
            engine: memoryEngine(await policy(), { explain: true }),
            grants: store,
          })
          return json(
            await authz.can(
              await principalOf(body.subject as string),
              body.action as string,
              readResource(body.resource),
              ctx,
            ),
          )
        }
        if (method === 'GET' && path === '/audit') {
          await need('authz.read')
          const entries = await store.auditLog()
          return json({ entries, chain: await verifyAuthzAuditChain(entries) })
        }
        if (method === 'GET' && path === '/approvals') {
          await need('authz.read')
          const state = url.searchParams.get('state')
          return json({
            approvals: await approvals.list((state as AuthzApprovalState | null) ?? undefined),
          })
        }
        if (method === 'POST' && (m = /^\/approvals\/([^/]+)\/(approve|reject)$/.exec(path))) {
          const u = await need('authz.approve')
          const reason = readReason((await readBody(request)).reason)
          const approval = await approvals.get(decodeURIComponent(m[1]!))
          if (!approval) throw new Problem(404, 'NOT_FOUND', 'No such approval request')
          if (approval.requestedBy === u.id)
            throw new Problem(403, 'FORBIDDEN', 'A second person must decide')
          const decided = await approvals.decide(approval.id, {
            state: m[2] === 'approve' ? 'applied' : 'rejected',
            decidedBy: u.id,
            decisionReason: reason,
          })
          if (!decided) throw new Problem(409, 'CONFLICT', 'The request is not pending')
          if (decided.state === 'applied')
            await apply(decided.change, {
              actor: { id: decided.requestedBy },
              source: 'api',
              reason: `${decided.reason} (approved by ${u.id}: ${reason})`,
            })
          return json(decided)
        }
        throw new Problem(404, 'NOT_FOUND', `No route for ${method} /authz${path}`)
      } catch (e) {
        if (!(e instanceof Problem)) throw e
        return new Response(
          JSON.stringify({ type: 'about:blank', title: e.message, status: e.status, code: e.code }),
          {
            status: e.status,
            headers: { 'content-type': 'application/problem+json' },
          },
        )
      }
    },
  }
}
