# benchdog-flask

[Benchdog](https://ember-workbench.dev/benchdog/) Authz for Flask. The package has an extension and
view decorators. It uses `benchdog-authz`.

Benchdog does not do the login flow. Your app checks the token or the session (for example with
Authlib or PyJWT) and gives the principal.

## Install

```bash
pip install benchdog-flask
```

## Set up

```python
from benchdog_authz import create_authz, memory_engine
from flask import Flask, request

from benchdog_flask import FlaskAuthz

app = Flask(__name__)
authz = create_authz(memory_engine(policy), grants=grants)
FlaskAuthz(app, authz, principal=lambda: principal_from_token(request.headers.get("Authorization")))
```

For an app factory, make `FlaskAuthz(principal=...)` first. Then call
`ext.init_app(app, authz)`. `FlaskAuthz` also takes `context`: `() -> Context`.

## Views

```python
from flask import jsonify

from benchdog_flask import authz_required, decision_of, principal_of, principal_required, scope


@app.get("/invoices/<id>")
@authz_required("read", lambda id: {"kind": "invoice", "id": id, "attributes": {}})
def show(id):
    return jsonify({"id": id, "by": principal_of()["id"]})


@app.get("/invoices")
@principal_required
def index():
    plan = scope("read", "invoice")
    ...
```

- `authz_required(action, resource)`: the check. `resource` gets the URL variables of the view.
  `decision_of()` gives the decision in the view.
- `principal_required`: 401 with no principal.
- `principal_of()`: the principal of the request, or `None`. `flask.g` keeps it.
- `scope(action, kind)`: the query plan. With no principal, it is `"never"`.

A response of 401 has the body `{"error": "unauthenticated"}`. A response of 403 has
`{"error": "forbidden", "reason": ..., "policy": ...}`. A failed check gives 403 with the reason
`ERROR`. An error never allows.

## Checks

```bash
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
```

`test-apps/django/authz.test.ts` runs the authz host contract (`packages/authz-tests`) against
`tests/contract_server.py` from `pnpm python:check`.
