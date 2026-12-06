import type { Grant } from './types.js'

/** The tenant and (optionally) the resource of a check (SPEC 11.4). */
export interface Target {
  tenant?: string
  resource?: { kind: string; id?: string }
}

/** True when a grant is in scope for a target (SPEC 11.4). */
export function inScope(grant: Grant, target: Target): boolean {
  if (grant.resource) {
    const r = target.resource
    return (
      r !== undefined &&
      r.id !== undefined &&
      grant.resource.kind === r.kind &&
      grant.resource.id === r.id &&
      (grant.tenant === undefined || grant.tenant === target.tenant)
    )
  }
  return grant.tenant === undefined || grant.tenant === target.tenant
}

/** Claim roles become grants in the tenant of the principal (SPEC 11.4). */
export function claimGrants(principal: { id: string; tenant?: string }, roles: string[]): Grant[] {
  return roles.map(role => ({
    subject: principal.id,
    role,
    ...(principal.tenant === undefined ? {} : { tenant: principal.tenant }),
  }))
}

/** The effective roles for a target, in sorted order. Deny wins (SPEC 11.4). */
export function effectiveRoles(
  principal: { id: string; tenant?: string },
  claimRoles: string[],
  grants: Grant[],
  target: Target,
): string[] {
  const allowed = new Set<string>()
  const denied = new Set<string>()
  for (const g of [...claimGrants(principal, claimRoles), ...grants]) {
    if (g.subject !== principal.id || !inScope(g, target)) continue
    ;(g.effect === 'deny' ? denied : allowed).add(g.role)
  }
  return [...allowed].filter(r => !denied.has(r)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
}
