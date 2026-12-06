# 0106: Execution and test infrastructure

Status: accepted (2026-12-03)

## Context

The plan expected a cloud session with no access to the owner's machine. The A0 to A13 work
started on the owner's machine, with Docker. That session could not push to the repo (see
"Changes to the plan" in `AUTHZ_PLAN.md`).

## Decision

- The engine and IdP stand-ins run in Docker, with pinned images:
  `openpolicyagent/opa:1.23.0`, `ghcr.io/cerbos/cerbos:0.58.0`, `openfga/openfga:v1.23.0` and
  `ghcr.io/navikt/mock-oauth2-server:7.0.2`.
- The CI job `authz services` starts the same images and runs `pnpm test:authz-services`.
- A container test reads its URL from an environment variable
  (`BENCHDOG_TEST_OPA_URL`, `BENCHDOG_TEST_CERBOS_URL`, `BENCHDOG_TEST_OPENFGA_URL`,
  `BENCHDOG_TEST_OIDC_URL`). It does not run in `pnpm test`, as the database tests do not.
- Live IdP tests need `BENCHDOG_LIVE_<IDP>_*` secrets. They run in a separate script. With no
  secrets, they do not run, and each PR body says so.

## Consequences

`pnpm test` needs no server. The container tests run in the session and in CI. The live tests
run only where the secrets exist.
