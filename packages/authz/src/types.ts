import type { AuthzAuditEntry } from './audit.js'

/** A JSON value. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

/** Facts about the request, made by the host (SPEC 11.1). */
export type Context = Record<string, unknown>

/** Who asks (SPEC 11.1). Made by an identity adapter. */
export interface Principal {
  /** The IdP subject, or the host user id. */
  id: string
  /** `service` for machine (client credentials) tokens. */
  kind: 'user' | 'service'
  tenant?: string
  /** Before a check: the claim roles. The core gives the engine the effective roles. */
  roles: string[]
  /** Permission patterns given to the principal directly, for example from token scopes. */
  permissions?: string[]
  attributes: Record<string, unknown>
}

/** What the principal acts on (SPEC 11.1). */
export interface Resource {
  kind: string
  id?: string
  tenant?: string
  attributes: Record<string, unknown>
}

/** A literal or a reference (SPEC 11.3). */
export type Operand = string | number | boolean | null | (string | number | boolean | null)[] | Ref
export interface Ref {
  ref: string
}

/** A condition (SPEC 11.3). */
export type Condition =
  | boolean
  | { and: Condition[] }
  | { or: Condition[] }
  | { not: Condition }
  | { eq: [Operand, Operand] }
  | { ne: [Operand, Operand] }
  | { in: [Operand, Operand] }
  | { lt: [Operand, Operand] }
  | { lte: [Operand, Operand] }
  | { gt: [Operand, Operand] }
  | { gte: [Operand, Operand] }

export interface Rule {
  name: string
  effect: 'allow' | 'deny'
  permissions: string[]
  when: Condition
  description?: string
}

/** Roles and rules (SPEC 11.2). */
export interface Policy {
  roles: Record<string, { permissions: string[]; description?: string }>
  rules: Rule[]
}

/** A role for a subject in a scope (SPEC 11.4). */
export interface Grant {
  subject: string
  role: string
  effect?: 'allow' | 'deny'
  tenant?: string
  resource?: { kind: string; id: string }
}

export interface ExplainStep {
  step: 'deny' | 'role' | 'permission' | 'allow'
  name: string
  matched: boolean
}

/** The result of a check (SPEC 11.5). */
export interface Decision {
  allow: boolean
  reason: 'ALLOW' | 'DENY' | 'NO_MATCH' | 'ERROR'
  /** The rule, role or permission that decided. */
  policy?: string
  /** Only when explain is on. */
  trace?: ExplainStep[]
}

/** `always`, `never`, or a condition on `resource.*` (SPEC 11.7). */
export type QueryPlan = 'always' | 'never' | { condition: Condition }

export interface Check {
  action: string
  resource: Resource
}

/** The port that each policy engine adapter implements (ADR 0102). */
export interface PolicyEngine {
  /** The principal has its effective roles for the resource (SPEC 11.4). */
  check(
    principal: Principal,
    action: string,
    resource: Resource,
    context?: Context,
  ): Promise<Decision>
  checkMany(principal: Principal, checks: Check[], context?: Context): Promise<Decision[]>
  plan(principal: Principal, action: string, kind: string, context?: Context): Promise<QueryPlan>
}

/** Who made a change to the authz store (SPEC 11.10). */
export interface StoreAuditInput {
  actor: { id: string; name?: string }
  source: 'dashboard' | 'api' | 'cli' | 'code' | 'worker' | 'external'
  reason?: string
}

/** Where the dashboard grants live. */
export interface GrantStore {
  grantsFor(subject: string): Promise<Grant[]>
  /** Adds a grant. A grant that the store has already gives no change and no audit entry. */
  grant(grant: Grant, audit?: StoreAuditInput): Promise<void>
  revoke(grant: Grant, audit?: StoreAuditInput): Promise<void>
  list(): Promise<Grant[]>
}

/** A role that the dashboard adds (SPEC 11.10). */
export interface RoleDefinition {
  permissions: string[]
  description?: string
}

/** A grant store that also keeps roles and the authz audit chain (SPEC 11.10). */
export interface AuthzStore extends GrantStore {
  roles(): Promise<Record<string, RoleDefinition>>
  putRole(name: string, role: RoleDefinition, audit?: StoreAuditInput): Promise<void>
  deleteRole(name: string, audit?: StoreAuditInput): Promise<void>
  /** The authz audit entries, oldest first. */
  auditLog(): Promise<AuthzAuditEntry[]>
}

/** A user of the IdP directory (decision 12). */
export interface DirectoryUser {
  id: string
  email?: string
  name?: string
  blocked?: boolean
  /** The roles that the IdP gives (for example Auth0 roles or the Clerk org role). */
  roles?: string[]
}

/**
 * User management through the management API of the IdP (decision 12). Benchdog keeps no user
 * table: these calls go to the IdP. Generic OIDC has no directory API; use a host hook there.
 */
export interface DirectoryAdapter {
  list(options?: { query?: string; limit?: number; cursor?: string }): Promise<{
    users: DirectoryUser[]
    next?: string
  }>
  get(id: string): Promise<DirectoryUser | null>
  invite(input: { email: string; name?: string; tenant?: string; roles?: string[] }): Promise<{
    id?: string
  }>
  block(id: string): Promise<void>
  unblock(id: string): Promise<void>
  remove(id: string): Promise<void>
  /** Sets the roles that the IdP gives to the user, in a tenant (an organization) when given. */
  setIdpRoles(id: string, roles: string[], tenant?: string): Promise<void>
}

/** Makes a principal from the host's signed-in user or a bearer token (ADR 0103). */
export interface IdentityAdapter<HostUser = unknown> {
  principalFrom(input: HostUser | { token: string }): Promise<Principal | null>
}

/** Thrown when an engine cannot express a plan in the QueryPlan grammar (SPEC 11.7). */
export class UnsupportedPlanError extends Error {
  override name = 'UnsupportedPlanError'
}
