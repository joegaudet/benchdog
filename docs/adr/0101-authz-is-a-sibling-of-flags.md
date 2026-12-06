# 0101: Host authz is a sibling of flags

Status: accepted (2026-12-03)

## Context

Benchdog has flags. The host applications also need RBAC and ABAC for their own resources, for
example an invoice or a project. The users are the users of the host application, not the
operators of the Benchdog dashboard.

## Decision

Authz has its own packages: `@benchdog-ts/authz` and the engine, identity, directory and query
packages, the `benchdog-authz` gem and the `benchdog-authz` PyPI package. They are siblings of
the flag packages. An authz decision is not a flag, and the flag evaluator does not change.

The two families share the host adapters (a new `./authz` subpath in each host package), the
store connections, the audit log and the dashboard.

## Consequences

A host can use Authz with no flags, and flags with no Authz. The flag packages get no new
runtime dependency. The authz packages use their own spec version (see 0102), so a change to
Authz does not change the flag cores.
