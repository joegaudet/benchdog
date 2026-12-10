# benchdog-fastapi

[Benchdog](https://ember-workbench.dev/benchdog/) Authz for FastAPI. The package has dependencies for
the principal of a request, for a check, and for `scope`. It uses `benchdog-authz`.

Benchdog does not do the login flow. Your app checks the token (for example with PyJWT) and
gives the principal.

## Install

```bash
pip install benchdog-fastapi
```

## Set up

```python
from benchdog_authz import create_authz, memory_engine
from benchdog_authz.claims import map_auth0_claims
from fastapi import FastAPI, Request

from benchdog_fastapi import setup_authz

app = FastAPI()
authz = create_authz(memory_engine(policy), grants=grants)


def principal(request: Request):
    claims = check_token(request.headers.get("authorization"))  # Your PyJWT check.
    return map_auth0_claims(claims) if claims else None


setup_authz(app, authz, principal=principal)
```

`principal` can be `async`. A `principal` that does blocking I/O must be `async`, or it stops
the event loop. `setup_authz` also takes `context`: `(request) -> Context`.

## Routes

```python
from typing import Annotated

from benchdog_authz import Decision, Principal, QueryPlan
from fastapi import Depends

from benchdog_fastapi import require_can, require_principal, scope


def invoice(id: str):
    return {"kind": "invoice", "id": id, "attributes": {"ownerId": owner_of(id)}}


@app.get("/invoices/{id}")
def show(id: str, decision: Annotated[Decision, Depends(require_can("read", invoice))]): ...


@app.get("/invoices")
def index(plan: Annotated[QueryPlan, Depends(scope("read", "invoice"))]): ...


@app.get("/me")
def me(p: Annotated[Principal, Depends(require_principal)]): ...
```

- `principal`: the principal of the request, or `None`.
- `require_principal`: the principal. With no principal, the response is 401.
- `require_can(action, resource)`: the check. `resource` is a dependency too: FastAPI gives it
  the path parameters by their names. The dependency gives the decision.
- `scope(action, kind)`: the query plan. Give it to an ORM filter (`build_filter`).

A response of 401 has the body `{"error": "unauthenticated"}`. A response of 403 has
`{"error": "forbidden", "reason": ..., "policy": ...}`. A failed check gives 403 with the reason
`ERROR`. An error never allows. The check runs in a thread, because the grant store can do
blocking I/O.

## Checks

```bash
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
```

`test-apps/django/authz.test.ts` runs the authz host contract (`packages/authz-tests`) against
`tests/contract_server.py` from `pnpm python:check`.
