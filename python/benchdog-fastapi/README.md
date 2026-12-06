# benchdog-fastapi

[Benchdog](https://joegaudet.com/benchdog/) feature flags and Authz for FastAPI. The package has:

- A flag store on SQLAlchemy, with an Alembic script.
- The admin API and the dashboard, at one mount point.
- A dependency that gives each request a flag client and the actor.
- The `flag_enabled` function for Jinja templates.
- The `benchdog_fastapi.schedules` command, for cron.
- Authz: dependencies for the principal, a check and `scope`, and a SQLAlchemy filter.

## Install

```bash
pip install "benchdog-fastapi[sqlalchemy]"   # Add "jinja" for the template function.
```

The tables are on `benchdog_fastapi.models.metadata`. Make them with
`metadata.create_all(engine)`, or add `metadata` to the target metadata of Alembic. To use the
Alembic script, copy `benchdog_fastapi/migrations/alembic_benchdog_tables.py` into the `versions`
folder. Then set its `down_revision` to the current head (`alembic heads`). The tables are the
same as the tables of `benchdog-django`.

## Settings

```python
from sqlalchemy import create_engine

from benchdog_fastapi.flags import Benchdog

benchdog = Benchdog(
    engine=create_engine(os.environ["DATABASE_URL"]),  # The flags and the approval requests.
    # The order is the promotion order. A protected environment needs an approval for a change.
    environments=[
        {"name": "development", "promotes_to": "production"},
        {"name": "production", "protected": True},
    ],
    environment="production",  # The environment of the flag client. Default: the first one.
    authenticate=authenticate,  # (request) -> {"id": ..., "name": ...} or None
    role_for=role_for,  # (user, environment) -> "viewer" ... "admin" or None
    actor_for=actor_for,  # (request, user) -> {"id": "user:42"} or None
    groups=GROUPS,  # {"staff": lambda actor: ...}
    cron_secret=os.environ["BENCHDOG_CRON_SECRET"],  # Turns on POST api/cron/schedules.
    references=REFERENCES,  # The output of `benchdog refs --json`.
    audience=AUDIENCE,  # {"groups": [...], "actor_types": [...], "lookup_actors": fn}
)
```

The options are the keys of the `BENCHDOG` setting of `benchdog-django`. `environments`,
`authenticate` and `role_for` are necessary. The `store` option replaces the SQLAlchemy store,
for example with a `benchdog.MemoryStore()` in tests. With no `engine`, the approval requests are
in memory.

```python
# myapp/flags.py
def authenticate(request):
    user = request.session.get("user")  # Your sign-in.
    return {"id": str(user["id"]), "name": user["name"]} if user else None


def role_for(user, environment):
    return "admin"


def actor_for(request, user):
    return {"id": f"user:{user['id']}"} if user else None
```

`authenticate` can be `async`. `role_for` and `actor_for` run in a thread. The store does blocking
I/O on a SQLAlchemy `Engine`, so the routes call it in a thread. An `AsyncEngine` does not fit.

The package includes the dashboard. `dashboard_dir` serves another build.

## URLs

```python
app = FastAPI()
app.include_router(benchdog.router, prefix="/benchdog")
```

The dashboard is at `benchdog/`, and the API is at `benchdog/api/`. The routes are not in the
OpenAPI document of the app. To prevent CSRF, a write that has no `Authorization` or
`X-Benchdog-Source` header is not signed in. The dashboard sends `X-Benchdog-Source`.

## Flags in a route and a template

```python
from typing import Annotated

from fastapi import Depends, Request
from fastapi.templating import Jinja2Templates

from benchdog_fastapi.flags import Flags
from benchdog_fastapi.templating import flag_enabled

templates = Jinja2Templates(directory="templates")
templates.env.globals["flag_enabled"] = flag_enabled


@app.get("/checkout")
def checkout(request: Request, flags: Annotated[Flags, Depends(benchdog.flags)]):
    if flags.enabled("new-checkout"):
        ...
    theme = flags.value("theme", "light")
    return templates.TemplateResponse(request, "checkout.html")
```

```jinja
{% if flag_enabled("new-checkout") %}...{% endif %}
```

`flags.client` is the flag client, and `flags.actor` is the actor of the request. The template
function needs the `benchdog.flags` dependency on the route. To give it to each route, use
`FastAPI(dependencies=[Depends(benchdog.flags)])`. Evaluation does no I/O. Each request reads the
store version, and the client loads the flag set again when the version changes.

## Schedules

Run this command from cron, for example each minute. The argument is the import path of your
`Benchdog`:

```bash
python -m benchdog_fastapi.schedules myapp.flags:benchdog
```

The evaluator applies due schedule steps at read time. The command writes them into the flags,
with an audit entry.

## Authz

The package has dependencies for the principal of a request, for a check, and for `scope`. It uses
`benchdog-authz`.

Benchdog does not do the login flow. Your app checks the token (for example with PyJWT) and
gives the principal.

### Set up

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

### Routes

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
- `scope(action, kind)`: the query plan. Give it to `sql_filter`.

A response of 401 has the body `{"error": "unauthenticated"}`. A response of 403 has
`{"error": "forbidden", "reason": ..., "policy": ...}`. A failed check gives 403 with the reason
`ERROR`. An error never allows. The check runs in a thread, because the grant store can do
blocking I/O.

### SQLAlchemy

```python
from sqlalchemy import select

from benchdog_fastapi.query import model_resource, sql_filter


def invoice_row(id: int, db: Db) -> Invoice:
    row = db.get(Invoice, id)
    if row is None:
        raise HTTPException(404)
    return row


def invoice(row: Annotated[Invoice, Depends(invoice_row)]):
    return model_resource("invoice", row)


@app.get("/invoices/{id}")
def show(
    row: Annotated[Invoice, Depends(invoice_row)],
    decision: Annotated[Decision, Depends(require_can("read", invoice))],
): ...


@app.get("/invoices")
def index(plan: Annotated[QueryPlan, Depends(scope("read", "invoice"))], db: Db):
    columns = {"resource.id": Invoice.id, "resource.attributes.ownerId": Invoice.owner_id}
    return db.scalars(select(Invoice).where(sql_filter(plan, columns))).all()
```

`model_resource(kind, row)` gives the resource of a row. A row with an `authz_resource()` method
gives its own resource. Any other row gives its primary key as the id. FastAPI calls a
dependency one time for each request, so the route and the check get the same row.

`sql_filter` turns a query plan into a `WHERE` clause for any `select()`. A column can be a
mapped attribute, a table column or a column of the select. It keeps the null rules of SPEC
11.3: a comparison with a NULL column is false, also `ne` and `not in`. A plan that it cannot
turn into a filter raises `UnsupportedPlanError`. Then check each record.

## Checks

```bash
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
```

The store and filter tests also run on PostgreSQL when `BENCHDOG_TEST_POSTGRES_URL` is set.
`test-apps/django` runs the HTTP contract suite (`packages/api-tests`) against
`tests/admin_api_server.py`, and the authz host contract (`packages/authz-tests`) against
`tests/contract_server.py`, from `pnpm python:check`.

## Limits

- uvicorn waits for open responses when it stops, and a dashboard stream does not end by itself.
  Set `--timeout-graceful-shutdown`.
- Nothing records the usage counts on the flag page yet.
