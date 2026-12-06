# 0102: One engine port and a neutral QueryPlan

Status: accepted (2026-12-03)

## Context

Hosts use different policy engines: Casbin, Cerbos, OPA and OpenFGA. Each engine has its own
policy language and its own form of partial evaluation. The ORM adapters must turn "what can
this user see" into a query filter, with no knowledge of the engine.

## Decision

- Each engine adapter implements one `PolicyEngine` port: `check`, `checkMany` and `plan`.
- Benchdog defines a small default model (roles, permissions and ABAC rules). Each engine
  adapter compiles the default model into the native form of its engine. The host can replace
  the default with its own model.
- `plan` returns a `QueryPlan`: `always`, `never`, or a condition tree (`eq`, `in`, `and`, `or`,
  `not`, and the comparisons) on resource fields. It is an output format, not a policy language.
- When an engine cannot express a case, the adapter throws `UnsupportedPlanError`. The vectors
  mark these cases for each engine, and the tests check that the error comes.
- Authz has its own spec version in `spec/AUTHZ_VERSION`. Each authz core has an
  `AUTHZ_SPEC_VERSION` constant, and its tests check it against that file. The flag
  `spec/VERSION` does not change for Authz.

## Consequences

One set of vectors tests all engines in all languages. An engine that cannot do a case says so
with a typed error, and does not give a wrong answer.
