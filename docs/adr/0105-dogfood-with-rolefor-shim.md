# 0105: The dashboard uses Authz, with a `roleFor` shim

Status: accepted (2026-12-03)

## Context

The dashboard and the admin API have four roles today (viewer, editor, approver, admin), from a
host `roleFor(user, env)` hook. Current hosts must not break.

## Decision

The dashboard permissions are `flag.read`, `flag.write`, `flag.kill`, `flag.promote`,
`approval.approve`, `audit.read`, `segment.write`, `authz.role.write`, `authz.grant.write`,
`authz.user.manage`, and (after the merge with Observe) `observe.read`, `observe.write` and
`observe.admin`. The four roles become built-in roles with these permissions. When a host
gives `roleFor`, a shim turns its answer into a grant for the environment. The admin API
contract tests (38 in `packages/api-tests` on 2026-12-03, not 23 as the plan said) must pass with
no change.

## Consequences

A host that gives only `roleFor` sees no change. A host that uses Authz gets the dashboard
permissions in its own policy.
