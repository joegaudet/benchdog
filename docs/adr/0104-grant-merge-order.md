# 0104: Grant merge order

Status: accepted (2026-12-03)

## Context

Roles come from two sources: the IdP claims and the grants that the dashboard writes to the
Benchdog store. A grant has a scope: global, one tenant, or one resource.

## Decision

- Claim roles become grants with the source `claims` and the tenant of the principal.
- Store grants keep their own scope and can have the effect `deny`.
- For a check, the core finds the grants in the scope of the resource: global grants, grants
  for the tenant of the resource (or of the principal), and grants for the resource itself.
- A role is effective when an `allow` grant for it is in scope and no `deny` grant for it is in
  scope. Deny wins. The order of the sources does not change the result.
- The engine gets the principal with the effective roles only. Thus the engines do not need to
  know about grant scopes.

## Consequences

The `merge` vectors test this order in each core. A dashboard deny grant removes a role that
the IdP gives, and the audit log records it.
