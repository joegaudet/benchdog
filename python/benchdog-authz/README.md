# benchdog-authz (Python)

The Python authz core of [Benchdog](https://joegaudet.com/benchdog/). Authz gives RBAC and ABAC
checks to the host app. It is a port of the TypeScript core `@benchdog-ts/authz`. It passes the
shared vectors in `spec/vectors/authz/` (SPEC section 11).

The package has:

- Conditions (SPEC 11.3), the decision with an explain trace (SPEC 11.5, 11.6) and query plans
  (SPEC 11.7).
- The merge of claim roles and grants (SPEC 11.4).
- `memory_engine`, the reference engine. It runs in process and needs no engine library.
- `create_authz`, the API for the host: `can`, `can_many`, `scope` and `principal_for`.
- Claim mappers for OIDC, Auth0, Clerk, WorkOS, Supabase and Firebase (`benchdog_authz.claims`).
- The authz audit chain (SPEC 11.10) and `MemoryGrantStore`, a store for grants and roles.
- `build_filter`, which turns a query plan into a filter for an ORM or a SQL builder.

The code is synchronous, as the `benchdog` package is.

## A check

```python
from benchdog_authz import MemoryGrantStore, create_authz, memory_engine

policy = {
    "roles": {"viewer": {"permissions": ["invoice.read"]}},
    "rules": [
        {
            "name": "freeze",
            "effect": "deny",
            "permissions": ["invoice.void"],
            "when": {"eq": [{"ref": "context.freeze"}, True]},
        }
    ],
}
grants = MemoryGrantStore()
authz = create_authz(memory_engine(policy), grants=grants)

ana = {"id": "ana", "kind": "user", "tenant": "acme", "roles": ["viewer"], "attributes": {}}
invoice = {"kind": "invoice", "id": "i1", "attributes": {}}
decision = authz.can(ana, "read", invoice)  # {"allow": True, "reason": "ALLOW", ...}
```

When the engine fails, the decision is `{"allow": False, "reason": "ERROR"}`. An error never
allows.

## Claims

Check the token first (for example with PyJWT). Then give the claims to the mapper of your IdP:

```python
from benchdog_authz.claims import map_auth0_claims, map_oidc_claims

principal = map_auth0_claims(claims)
principal = map_oidc_claims(claims, roles_claim="realm_access.roles", tenant_claim="tid")
```

A mapper raises `ValueError` when the token has no subject (`sub`).

## List only what the principal can see

`authz.scope` gives a query plan. `build_filter` turns the plan into a filter. Give it the column
of each reference and a builder for your ORM:

```python
from benchdog_authz import build_filter

plan = authz.scope(ana, "read", "invoice")
where = build_filter(plan, {"resource.id": "id", "resource.tenant": "tenant"}, builder)
```

The filter gives the SPEC 11.3 result for a NULL column. When the plan cannot be a filter,
`build_filter` raises `UnsupportedPlanError`. Then check each record with `authz.can`.

## Stores

A store keeps grants, roles and the audit chain. Each change writes one audit entry. Use
`benchdog_authz.store_contract.AUTHZ_STORE_CONTRACT` to test your store:

```python
import pytest

from benchdog_authz.store_contract import AUTHZ_STORE_CONTRACT, AuthzStoreCase


@pytest.mark.parametrize("case", AUTHZ_STORE_CONTRACT, ids=lambda case: case.__name__)
def test_store(case: AuthzStoreCase) -> None:
    case(MyStore())
```

## Development

```bash
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
```
